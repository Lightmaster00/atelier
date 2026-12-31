<script setup lang="ts">
import type { Object3D, Mesh, MeshStandardMaterial } from "three"
import type { Bbox } from "~~/shared/geometry"
import { arrange, isInPlace, stand, standBox, UPS } from "~~/shared/assembly"
import type { Up } from "~~/shared/assembly"
import { decodePreview } from "~~/shared/preview-format"

/** All the parts of a model in one view: assembled, spread apart or side by side. */
export interface ViewerPart { id: number; name: string; bbox: Bbox | null; preview_url: string | null; fine?: { url: string; size: number } | null }
const props = defineProps<{ parts: ViewerPart[]; pending?: number; up?: Up; tint?: string | null; bare?: boolean }>()
const emit = defineEmits<{ stand: [up: Up]; shown: [] }>()
const hidden = defineModel<Set<number>>("hidden", { default: () => new Set() })
const picked = defineModel<number | null>("picked", { default: null })
const { t } = useI18n()

const canvas = ref<HTMLCanvasElement | null>(null)
const error = ref("")
const loaded = ref(0)
const spread = ref(0)
const ready = computed(() => props.parts.filter((p) => p.bbox && p.preview_url) as Array<ViewerPart & { bbox: Bbox; preview_url: string }>)
const inPlace = computed(() => ready.value.length > 0 && isInPlace(ready.value))
const up = computed<Up>(() => props.up ?? "z")
/** The parts once the model stands on Z. */
const standing = computed(() => ready.value.map((p) => ({ ...p, bbox: standBox(up.value, p.bbox) })))
const turn = () => emit("stand", UPS[(UPS.indexOf(up.value) + 1) % UPS.length]!)
const choice = ref<"assembled" | "flat" | null>(null) // null: follow the detection
const mode = computed(() => choice.value ?? (inPlace.value ? "assembled" : "flat"))
const pickedName = computed(() => props.parts.find((p) => p.id === picked.value)?.name)

// Resin grey first, then soft colours that tell neighbours apart.
const TINTS = [0xc6c9d0, 0x7fa3f0, 0xf0a48c, 0x8ccfb4, 0xe8c873, 0xb59be6, 0x86c3dc, 0xe59ab8, 0xa9b27c, 0xd0b49a]

/** One resin for the whole model, or one colour per part. */
const colour = (id: number) => (props.tint ? new THREE.Color(props.tint) : new THREE.Color(ready.value.length === 1 ? TINTS[0] : TINTS[ready.value.findIndex((r) => r.id === id) % TINTS.length]))

let scene: any, camera: any, controls: any, renderer: any, THREE: typeof import("three")
let stop: (() => void) | null = null
let closed = false
const meshes = new Map<number, Mesh>()

function draw() { if (renderer && !closed) renderer.render(scene, camera) }
let frame = 0
function redraw() { if (!frame) frame = requestAnimationFrame(() => { frame = 0; controls?.update(); draw() }) }

function place() {
  if (!scene) return
  const offsets = arrange(standing.value, mode.value === "assembled")
  const all = new THREE.Box3()
  for (const p of standing.value) all.union(new THREE.Box3(new THREE.Vector3(...p.bbox.min), new THREE.Vector3(...p.bbox.max)))
  const middle = all.getCenter(new THREE.Vector3())
  for (const p of standing.value) {
    const mesh = meshes.get(p.id)
    if (!mesh) continue
    mesh.position.set(...offsets.get(p.id)!)
    if (mode.value === "assembled" && spread.value > 0) {
      const c = new THREE.Vector3((p.bbox.min[0] + p.bbox.max[0]) / 2, (p.bbox.min[1] + p.bbox.max[1]) / 2, (p.bbox.min[2] + p.bbox.max[2]) / 2)
      mesh.position.add(c.sub(middle).multiplyScalar(spread.value / 100))
    }
  }
  redraw()
}

function look() {
  for (const [id, mesh] of meshes) {
    mesh.visible = !hidden.value.has(id)
    const material = mesh.material as MeshStandardMaterial
    material.emissive.setHex(id === picked.value ? 0x2a3f9a : 0)
    material.transparent = picked.value !== null && id !== picked.value
    material.opacity = material.transparent ? 0.45 : 1
    material.depthWrite = !material.transparent
    material.needsUpdate = true
  }
  redraw()
}

function frameAll() {
  if (!scene) return
  const box = new THREE.Box3()
  for (const mesh of meshes.values()) if (mesh.visible) box.expandByObject(mesh as Object3D)
  if (box.isEmpty()) return
  const centre = box.getCenter(new THREE.Vector3())
  const radius = box.getSize(new THREE.Vector3()).length() / 2
  const fit = Math.min(1, camera.aspect)
  const distance = (radius / Math.sin((camera.fov * Math.PI) / 360)) / fit
  camera.position.copy(centre).add(new THREE.Vector3(0.5, -1, 0.4).normalize().multiplyScalar(distance))
  camera.near = distance / 100
  camera.far = distance * 10
  camera.updateProjectionMatrix()
  controls.target.copy(centre)
  redraw()
}

async function loadParts() {
  const todo = ready.value.filter((p) => !meshes.has(p.id))
  const wanted = new Set(ready.value.map((p) => p.id))
  for (const [id, mesh] of meshes) {
    if (wanted.has(id)) continue
    scene.remove(mesh); mesh.geometry.dispose(); (mesh.material as MeshStandardMaterial).dispose(); meshes.delete(id); refined.delete(id)
  }
  loaded.value = meshes.size
  const next = async () => {
    for (let p = todo.shift(); p && !closed; p = todo.shift()) {
      try {
        const way = up.value
        const data = decodePreview(new Uint8Array(await (await fetch(p.preview_url)).arrayBuffer()))
        if (!data || closed || meshes.has(p.id) || way !== up.value) continue
        const at = data.positions
        if (way !== "z") for (let i = 0; i < at.length; i += 3) at.set(stand(way, at[i]!, at[i + 1]!, at[i + 2]!), i)
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute("position", new THREE.BufferAttribute(at, 3))
        geometry.setIndex(new THREE.BufferAttribute(data.indices, 1))
        geometry.computeVertexNormals()
        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: colour(p.id), roughness: 0.62, metalness: 0, side: THREE.DoubleSide }))
        mesh.userData.id = p.id
        scene.add(mesh)
        meshes.set(p.id, mesh)
        loaded.value = meshes.size
      } catch { /* one missing part does not empty the view */ }
    }
  }
  await Promise.all(Array.from({ length: 6 }, next))
  if (closed) return
  place(); look(); frameAll()
  if (meshes.size) emit("shown")
  refine()
}

/** The light copies show first; the real files replace them when they are few and the screen is large enough to tell. */
const refined = new Set<number>()
async function refine() {
  const list = ready.value.filter((p) => p.fine)
  if (!list.length || list.length > 12 || list.reduce((n, p) => n + p.fine!.size, 0) > 80e6 || !matchMedia("(min-width: 900px)").matches) return
  const { STLLoader } = await import("three/examples/jsm/loaders/STLLoader.js")
  for (const p of list) {
    const mesh = meshes.get(p.id), way = up.value
    if (!mesh || refined.has(p.id)) continue
    try {
      const res = await fetch(p.fine!.url)
      if (!res.ok) continue
      const geometry = new STLLoader().parse(await res.arrayBuffer())
      if (closed || meshes.get(p.id) !== mesh || way !== up.value) { geometry.dispose(); continue }
      const at = geometry.getAttribute("position").array as Float32Array
      if (way !== "z") { for (let i = 0; i < at.length; i += 3) at.set(stand(way, at[i]!, at[i + 1]!, at[i + 2]!), i) }
      geometry.computeVertexNormals() // many files leave theirs empty
      mesh.geometry.dispose()
      mesh.geometry = geometry
      refined.add(p.id)
      redraw()
    } catch { /* the light copy stays */ }
  }
}

onMounted(async () => {
  try {
    THREE = await import("three")
    const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js")
    if (closed) return
    const el = canvas.value!
    renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    scene = new THREE.Scene()
    camera = new THREE.PerspectiveCamera(35, 1, 0.1, 5000)
    camera.up.set(0, 0, 1) // printing files stand on Z
    controls = new OrbitControls(camera, el)
    controls.addEventListener("change", redraw)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x5a5560, 2))
    const sun = new THREE.DirectionalLight(0xffffff, 3)
    sun.position.set(-2, -3, 4)
    scene.add(sun)

    const observer = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight
      if (!w || !h) return
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      redraw()
    })
    observer.observe(el)

    // A click picks a part; a drag turns the view.
    let down: [number, number] = [0, 0]
    el.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY] })
    el.addEventListener("pointerup", (e) => {
      if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return
      const r = el.getBoundingClientRect()
      const ray = new THREE.Raycaster()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera)
      const hit = ray.intersectObjects([...meshes.values()].filter((m) => m.visible))[0]
      const id = (hit?.object.userData.id as number | undefined) ?? null
      picked.value = id === picked.value ? null : id
    })
    stop = () => {
      observer.disconnect(); controls.dispose()
      for (const mesh of meshes.values()) { mesh.geometry.dispose(); (mesh.material as MeshStandardMaterial).dispose() }
      renderer.dispose()
    }
    await loadParts()
  } catch (err) {
    error.value = t("viewer.unavailable", { msg: (err as Error).message })
  }
})
onBeforeUnmount(() => { closed = true; cancelAnimationFrame(frame); stop?.() })

watch(() => ready.value.map((p) => p.id).join(), () => { if (scene) loadParts() })
watch(up, () => {
  if (!scene) return
  for (const mesh of meshes.values()) { scene.remove(mesh); mesh.geometry.dispose(); (mesh.material as MeshStandardMaterial).dispose() }
  meshes.clear(); refined.clear()
  loadParts()
})
watch(mode, () => { place(); frameAll() })
watch(spread, place)
watch(() => props.tint, () => { for (const [id, mesh] of meshes) (mesh.material as MeshStandardMaterial).color.copy(colour(id)); redraw() })
watch([hidden, picked], look)

function hidePicked() {
  if (picked.value === null) return
  hidden.value = new Set([...hidden.value, picked.value])
  picked.value = null
}
function isolate() {
  hidden.value = new Set(props.parts.filter((p) => p.id !== picked.value).map((p) => p.id))
  picked.value = null
  nextTick(frameAll)
}
function showAll() {
  hidden.value = new Set()
  nextTick(frameAll)
}
</script>

<template>
  <div class="viewer" :class="{ bare }">
    <div class="stage">
      <canvas ref="canvas" :aria-label="t('assembly.canvas', { n: ready.length })" role="img" />
      <p v-if="error" class="note bad">{{ error }}</p>
      <template v-else-if="bare" />
      <p v-else-if="!ready.length" class="note">{{ pending ? t("assembly.preparing", { n: pending }) : t("assembly.none") }}</p>
      <p v-else-if="loaded < ready.length" class="note">{{ t("assembly.loading", { n: loaded, total: ready.length }) }}</p>
      <p v-else-if="pending" class="note">{{ t("assembly.preparing", { n: pending }) }}</p>
      <div v-if="picked !== null && !bare" class="picked">
        <strong>{{ pickedName }}</strong>
        <button class="small" @click="isolate">{{ t("assembly.isolate") }}</button>
        <button class="small" @click="hidePicked">{{ t("assembly.hide") }}</button>
      </div>
    </div>
    <div v-if="ready.length && !bare" class="bar">
      <span v-if="ready.length > 1" class="seg" role="group" :aria-label="t('assembly.layout')">
        <button :aria-pressed="mode === 'assembled'" @click="choice = 'assembled'">{{ t("assembly.assembled") }}</button>
        <button :aria-pressed="mode === 'flat'" @click="choice = 'flat'">{{ t("assembly.flat") }}</button>
      </span>
      <label v-if="ready.length > 1 && mode === 'assembled'" class="small">{{ t("assembly.spread") }} <input v-model.number="spread" type="range" min="0" max="150" /></label>
      <button v-if="hidden.size" class="small" @click="showAll">{{ t("assembly.showAll") }}</button>
      <button class="small" @click="frameAll">{{ t("assembly.recenter") }}</button>
      <button class="small" :title="t('assembly.standHint')" @click="turn">{{ t("assembly.stand") }}</button>
    </div>
    <p v-if="!bare && ready.length > 1 && !inPlace && mode === 'assembled'" class="small">{{ t("assembly.notInPlace") }}</p>
  </div>
</template>

<style scoped>
.stage { position: relative; height: min(74vh, 780px); min-height: 320px; }
/* Only to be looked at: a finger scrolls past it. */
.bare, .bare .stage { height: 100%; min-height: 0; pointer-events: none; }
canvas { width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; }
canvas:active { cursor: grabbing; }
.note { position: absolute; left: 0.8rem; top: 0.7rem; margin: 0; font-size: 0.9rem; color: inherit; }
.note.bad { color: var(--bad); }
.picked { position: absolute; left: 0.7rem; bottom: 0.7rem; right: 0.7rem; display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
.picked strong { background: var(--panel); color: var(--text); padding: 0.3rem 0.6rem; border-radius: var(--r-l); overflow-wrap: anywhere; }
.bar { display: flex; flex-wrap: wrap; gap: 0.7rem; align-items: center; margin-top: 0.6rem; }
.bar label { display: flex; align-items: center; gap: 0.5rem; }
@media (max-width: 900px) { .viewer:not(.bare) .stage { height: 52vh; } }
</style>
