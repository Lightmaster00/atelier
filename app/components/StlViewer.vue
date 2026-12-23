<script setup lang="ts">
/**
 * Client-side 3D viewer (three.js) — STL and OBJ, loaded on demand,
 * aucun rendu serveur. Le fichier est servi par /api/file.
 */
const props = defineProps<{ url: string; format?: string }>()

const { t } = useI18n()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const error = ref("")
const loading = ref(true)
let cleanup: (() => void) | null = null

onMounted(async () => {
  try {
    const THREE = await import("three")
    const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js")

    const canvas = canvasRef.value!
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    const scene = new THREE.Scene()

    const camera = new THREE.PerspectiveCamera(45, 2, 0.1, 5000)
    camera.up.set(0, 0, 1) // printing files stand on Z
    const controls = new OrbitControls(camera, canvas)
    controls.enableDamping = true

    scene.add(new THREE.AmbientLight(0xffffff, 0.5))
    const key = new THREE.DirectionalLight(0xffffff, 1.2)
    key.position.set(-1, -2, 3)
    scene.add(key)
    const fill = new THREE.DirectionalLight(0xffffff, 0.4)
    fill.position.set(2, 1, -1)
    scene.add(fill)

    const material = new THREE.MeshStandardMaterial({ color: 0xc9c2b4, metalness: 0.02, roughness: 0.8, flatShading: true })
    const isObj = (props.format ?? "").toLowerCase() === ".obj" || /\.obj(?:[?#]|$)/i.test(props.url)

    let object: any
    if (isObj) {
      const text = await fetch(props.url).then((r) => {
        if (!r.ok) throw new Error(t("viewer.downloadFailed", { status: r.status }))
        return r.text()
      })
      const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js")
      object = new OBJLoader().parse(text)
      object.traverse((c: any) => { if (c.isMesh) c.material = material })
    } else {
      const buffer = await fetch(props.url).then((r) => {
        if (!r.ok) throw new Error(t("viewer.downloadFailed", { status: r.status }))
        return r.arrayBuffer()
      })
      const { STLLoader } = await import("three/examples/jsm/loaders/STLLoader.js")
      const geometry = new STLLoader().parse(buffer)
      geometry.computeVertexNormals()
      object = new THREE.Mesh(geometry, material)
    }
    scene.add(object)

    // Framing: centers the part and places the camera from its bounding box.
    const box = new THREE.Box3().setFromObject(object)
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    object.position.sub(center)
    const maxDim = Math.max(size.x, size.y, size.z) || 1
    camera.position.set(maxDim * 0.8, -maxDim * 1.7, maxDim * 0.7)
    controls.target.set(0, 0, 0)
    camera.near = maxDim / 100
    camera.far = maxDim * 20
    camera.updateProjectionMatrix()

    function resize() {
      const w = canvas.clientWidth || 600
      const h = canvas.clientHeight || 420
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)

    let raf = 0
    function animate() {
      raf = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()
    loading.value = false

    cleanup = () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      controls.dispose()
      object.traverse?.((c: any) => c.isMesh && c.geometry?.dispose())
      material.dispose()
      renderer.dispose()
    }
  } catch (err) {
    error.value = t("viewer.unavailable", { msg: (err as Error).message })
    loading.value = false
  }
})

onBeforeUnmount(() => cleanup?.())
</script>

<template>
  <div style="position: relative">
    <canvas ref="canvasRef" style="width: 100%; height: 420px; display: block; background: var(--panel-2); border-radius: var(--r-l)"></canvas>
    <p v-if="loading" class="small muted" style="position: absolute; top: 0.5rem; left: 0.7rem">{{ t("viewer.loadingMesh") }}</p>
    <p v-if="error" class="small" style="color: var(--bad); position: absolute; top: 0.5rem; left: 0.7rem">{{ error }}</p>
    <p class="small muted" style="margin: 0.3rem 0 0">{{ t("viewer.hint") }}</p>
  </div>
</template>