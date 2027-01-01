<script setup lang="ts">
import { defaultGroup } from "~~/shared/assembly"
import type { Up } from "~~/shared/assembly"

interface FileRow { id: number; rel_path: string; ext: string; size: number; is_image: number; variant_name: string | null; dims: [number, number, number] | null; volume_mm3: number | null; bbox: any; preview_url: string | null; thumb_url: string | null; large_url: string | null; geometry_done: number }
interface Variant { id: number; name: string; kind: string }
interface PrintRow { id: number; result: string; notes: string | null; est_amount: number | null; cost: number | null; printer_name: string | null; created_at: string; photo_path: string | null }
interface Summary { parts: number; measured: number; in_place: boolean; dims: number[] | null; largest_part: number[] | null; volume_cm3: number; printers: Array<{ id: number; name: string; fits: boolean; max_scale: number; amount: number; unit: string; cost: number | null; enough: boolean | null }> }
interface Printer { id: number; name: string; technology: string; presets: Array<{ id: number; name: string }> }

// Formats affichables dans la visionneuse client (three.js).
const VIEWABLE_EXTS = new Set([".stl", ".obj"])

const { t, tCompleteness, tType, tFit, tResult } = useI18n()

const route = useRoute()
const id = Number(route.params.id)

const data = ref<{ model: Record<string, any>; up: Up; tags: string[]; lacks: string[]; web_photo: { site: string; page: string } | null; variants: Variant[]; files: FileRow[]; prints: PrintRow[]; summary: Summary } | null>(null)
const printers = ref<Printer[]>([])
const stock = ref<Array<Record<string, any>>>([])

// Manual edit (locked on the robot side)
const editing = ref(false)
const editForm = reactive({ name: "", category: "", collection: "", license: "", character: "", creator: "", type: "", tags: "" })
const editError = ref("")

// Part selection + Print panel
const selected = ref<Set<number>>(new Set())
const printerId = ref<number | null>(null)
const presetId = ref<number | null>(null)
const stockItemId = ref<number | null>(null)
const estimate = ref<any>(null)
const estimating = ref(false)

// Statut manuel + historique
const printForm = reactive({ result: "reussi", notes: "" })
const photoFile = ref<File | null>(null)

// Assembled view: one version of the model at a time
const variantFilter = ref<string | null>(null) // null = the parts shown by default, "" = everything
const hidden = ref<Set<number>>(new Set())
const picked = ref<number | null>(null)
const stage = ref<"3d" | "photos">("3d")
const photo = ref(0)
const viewing = ref<{ pictures: Array<{ src: string; name: string }>; start: number; main?: boolean } | null>(null)
function viewed(i: number) { if (viewing.value?.main) photo.value = i; viewing.value = null }
const original = ref<FileRow | null>(null) // full-detail view of one part
function fileUrl(f: FileRow): string {
  return `/api/file?path=${encodeURIComponent((data.value!.model.path as string) + "/" + f.rel_path)}`
}
const shortlist = useShortlist()

// The page takes the colour of the model; the resin on screen can be changed.
const paint = paintOf(id)
const ground = useGround()
onMounted(() => { ground.value = paint.ground })
onBeforeUnmount(() => { ground.value = null })
const RESINS = [["own", paint.resin], ["grey", "#c6c9d0"], ["ivory", "#f3e6c9"], ["parts", null]] as const
const resin = ref<(typeof RESINS)[number][0]>("own")

// The robot reads this model first; the page follows its progress.
let timer: ReturnType<typeof setTimeout> | undefined
const pending = ref(0)
async function prepare() {
  const before = pending.value
  pending.value = (await $fetch<{ left: number }>(`/api/models/${id}/prepare`, { method: "POST" }).catch(() => ({ left: 0 }))).left
  if (pending.value !== before && before) data.value = await $fetch(`/api/models/${id}`)
  if (pending.value) timer = setTimeout(prepare, 3000)
}
onBeforeUnmount(() => clearTimeout(timer))

const gone = ref("")
async function load() {
  data.value = await $fetch<NonNullable<typeof data.value>>(`/api/models/${id}`)
  printers.value = await $fetch("/api/printers").catch(() => [])
  const mats = await $fetch("/api/materials").catch(() => null)
  stock.value = (mats?.stock ?? []).filter((s: any) => !s.archived)

  // The last successful recipe is proposed by default next time.
  if (!prefilled.value && data.value.prints.length) {
    const last = data.value.prints.find((p: any) => p.result === "reussi")
    if (last) {
      prefilled.value = true
      if (last.printer_id && printers.value.some((p) => p.id === last.printer_id)) printerId.value = last.printer_id
      if (last.preset_id) presetId.value = last.preset_id
      if (last.stock_item_id && stock.value.some((s: any) => s.id === last.stock_item_id)) {
        stockItemId.value = last.stock_item_id
      }
    }
  }
}
const prefilled = ref(false)
onMounted(async () => {
  // Merged, set aside or deleted since the link was made.
  try { await load() } catch (err: any) { ground.value = null; gone.value = err.statusCode === 404 || Number.isNaN(id) ? t("model.gone") : t("common.failed", { msg: err.statusMessage ?? err.message }); return }
  // The photo first, the parts one button away.
  if (imageFiles.value.length) {
    if (route.query.view !== "3d" || !parts.value.length) stage.value = "photos"
    photo.value = 0
  }
  shortlist.load()
  prepare()
  loadMore()
})

// Under the model: its parts, the print to prepare, what came out before.
const tab = ref<"parts" | "print" | "history">("parts")
const more = ref<Array<Record<string, any>>>([])
const moreOf = ref<{ key: "license" | "creator"; value: string } | null>(null)
async function loadMore() {
  const m = data.value!.model
  const of = m.license && m.license !== "Original" ? { key: "license" as const, value: m.license as string } : !nobody(m.creator) ? { key: "creator" as const, value: m.creator as string } : null
  if (!of) return
  const rows = await $fetch<Array<Record<string, any>>>("/api/models", { query: { [of.key]: of.value, sort: "random", seed: id, limit: 9, nsfw: "hide" } }).catch(() => [])
  more.value = rows.filter((r) => r.id !== id).slice(0, 8)
  moreOf.value = of
}
const { nobody, categoryName } = useLibraryNames()
const { counts, refresh: refreshCounts } = useOverview()
const categories = computed(() => [...new Set(["figures", "tabletop", "home", "tools", ...(counts.value?.categories.map((c) => c.value) ?? []), data.value?.model.category])].filter(Boolean) as string[])
async function queueNow() { await addToQueue(); refreshCounts() }

function toggle(fileId: number) {
  const s = new Set(selected.value)
  s.has(fileId) ? s.delete(fileId) : s.add(fileId)
  selected.value = s
}

const meshFiles = computed(() => (data.value?.files ?? []).filter((f) => !f.is_image))
const imageFiles = computed(() => (data.value?.files ?? []).filter((f) => f.is_image).sort((a, b) => Number(isCover(b)) - Number(isCover(a)))) // the cover first
const isCover = (f: FileRow) => !!data.value?.model.cover && !!f.thumb_url?.endsWith(`/${data.value.model.cover}`)
const is3d = (f: FileRow) => VIEWABLE_EXTS.has(f.ext) || f.ext === ".3mf"
const group = computed(() => defaultGroup(meshFiles.value.map((f) => ({ ...f, variant: f.variant_name, hasMesh: is3d(f) }))))
const visibleFiles = computed(() => {
  if (variantFilter.value === null) return group.value.files.length ? group.value.files : meshFiles.value
  return variantFilter.value ? meshFiles.value.filter((f) => (f.variant_name ?? "Racine") === variantFilter.value) : meshFiles.value
})
// What the default view leaves out, by reason.
const leftOut = computed(() => {
  const by = new Map<string, string[]>()
  for (const { file, why } of group.value.left) by.set(why, [...(by.get(why) ?? []), file.rel_path.split("/").pop()!])
  return [...by].map(([why, names]) => ({ why, names }))
})
async function standUp(up: Up) {
  data.value!.up = up
  await $fetch(`/api/models/${id}/meta`, { method: "PATCH", body: { up } }).catch((err: any) => { editError.value = t("common.failed", { msg: err.statusMessage ?? err.message }) })
  data.value!.summary = (await $fetch<{ summary: Summary }>(`/api/models/${id}`)).summary
}
const parts = computed(() => visibleFiles.value.filter(is3d))
const viewerParts = computed(() => parts.value.map((f) => ({ id: f.id, name: f.rel_path.split("/").pop()!, bbox: f.bbox, preview_url: f.preview_url, fine: f.ext === ".stl" ? { url: fileUrl(f), size: f.size } : null })))
watch(variantFilter, () => { hidden.value = new Set(); picked.value = null })
function toggleHidden(fileId: number) {
  const s = new Set(hidden.value)
  if (!s.delete(fileId)) s.add(fileId)
  hidden.value = s
}
const allSelected = computed(() => visibleFiles.value.length > 0 && visibleFiles.value.every((f) => selected.value.has(f.id)))
function toggleAll() {
  selected.value = new Set(allSelected.value ? [] : visibleFiles.value.map((f) => f.id))
}

function startEdit() {
  const m = data.value!.model
  editForm.name = m.name ?? ""
  editForm.category = m.category ?? ""
  editForm.collection = m.collection === "Uncategorized" ? "" : m.collection ?? ""
  editForm.license = m.license ?? ""
  editForm.character = m.character_name ?? ""
  editForm.creator = m.creator ?? ""
  editForm.type = m.type ?? ""
  editForm.tags = data.value!.tags.join(", ")
  editError.value = ""
  editing.value = true
}
async function saveEdit() {
  // Only what changed is sent: everything sent gets locked.
  const m = data.value!.model
  const before = { license: m.license, character: m.character_name, creator: m.creator, type: m.type } as Record<string, string | null>
  const body: Record<string, unknown> = {}
  for (const k of ["license", "character", "creator", "type"] as const) if (editForm[k].trim() !== (before[k] ?? "")) body[k] = editForm[k]
  const tags = editForm.tags.split(",").map((s) => s.trim()).filter(Boolean)
  if (tags.join("\n") !== data.value!.tags.join("\n")) body.tags = tags
  if (Object.keys(body).length) {
    try {
      await $fetch(`/api/models/${id}/meta`, { method: "PATCH", body })
    } catch (err: any) {
      editError.value = t("common.failed", { msg: err.statusMessage ?? err.message })
      return
    }
  }
  // Name, category and collection are folders: the model moves.
  const place: Record<string, string> = {}
  for (const k of ["name", "category"] as const) if (editForm[k].trim() && editForm[k].trim() !== (m[k] ?? "")) place[k] = editForm[k]
  const collection = editForm.collection.trim() || "Uncategorized"
  if (collection !== (m.collection || "Uncategorized")) place.collection = collection
  if (Object.keys(place).length && !m.held) {
    try {
      const res = await $fetch<{ failed: Array<{ error: string }> }>("/api/models/move", { method: "POST", body: { ids: [id], ...place } })
      if (res.failed.length) { editError.value = t("common.failed", { msg: res.failed[0]!.error }); await load(); return }
    } catch (err: any) {
      editError.value = t("common.failed", { msg: err.statusMessage ?? err.message })
      return
    }
    refreshCounts()
  }
  editing.value = false
  await load()
}

// A photo is what most models lack to be complete.
const adding = ref(false)
async function addPhoto(e: Event) {
  const input = e.target as HTMLInputElement, file = input.files?.[0]
  if (!file) return
  adding.value = true
  editError.value = ""
  const fd = new FormData()
  fd.append("photo", file, file.name)
  try { await $fetch(`/api/models/${id}/photo`, { method: "POST", body: fd }); await load() } catch (err: any) { editError.value = t("common.failed", { msg: err.statusMessage ?? err.message }) }
  adding.value = false
  input.value = ""
}

async function wrongPhoto() {
  editError.value = ""
  try { await $fetch(`/api/models/${id}/photo`, { method: "DELETE" }); if (stage.value === "photos") stage.value = "3d"; photo.value = 0; await load() } catch (err: any) { editError.value = t("common.failed", { msg: err.statusMessage ?? err.message }) }
}

async function setStatus(status: string | null) {
  await $fetch(`/api/models/${id}/status`, { method: "POST", body: { manual_status: status } })
  await load()
}

const selectedPrinter = computed(() => printers.value.find((p) => p.id === printerId.value) ?? null)
const availableStock = computed(() =>
  stock.value.filter((s) => !selectedPrinter.value || s.technology === (selectedPrinter.value.technology === "fdm" ? "filament" : "resine")),
)

async function runEstimate() {
  if (!printerId.value || selected.value.size === 0) return
  estimating.value = true
  try {
    estimate.value = await $fetch("/api/estimate", {
      method: "POST",
      body: { modelId: id, fileIds: [...selected.value], printerId: printerId.value, presetId: presetId.value ?? undefined, stockItemId: stockItemId.value ?? undefined },
    })
  } finally {
    estimating.value = false
  }
}

async function exportFiles() {
  const paths = meshFiles.value.filter((f) => selected.value.has(f.id)).map((f) => f.rel_path)
  if (!paths.length) return
  const res = await $fetch.raw<Blob>("/api/export", { method: "POST", body: { modelId: id, filePaths: paths }, responseType: "blob" }).catch((err: any) => { editError.value = t("common.failed", { msg: err.statusMessage ?? err.message }); return null })
  if (!res?._data) return
  // One part comes as it is, several as an archive: the server knows the name.
  const name = res.headers.get("content-disposition")?.match(/filename\*=UTF-8''([^;]+)/)?.[1]
  const url = URL.createObjectURL(res._data)
  const a = document.createElement("a")
  a.href = url
  a.download = name ? decodeURIComponent(name) : `atelier-model${id}.zip`
  a.style.display = "none"
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// Print queue
const queueNote = ref("")
const queueVariant = ref<number | null>(null)
const queueMessage = ref("")
async function addToQueue() {
  queueMessage.value = ""
  try {
    await $fetch("/api/print-queue", { method: "POST", body: { model_id: id, variant_id: queueVariant.value, note: queueNote.value || null } })
    queueNote.value = ""
    queueMessage.value = t("queue.added")
  } catch (err: any) {
    queueMessage.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  }
}

// Photos of the successful prints, newest first
const successPhotos = computed(() => (data.value?.prints ?? []).filter((p) => p.result === "reussi" && p.photo_path))

async function recordPrint() {
  const res = await $fetch<{ ok: boolean; id: number }>("/api/prints", {
    method: "POST",
    body: {
      model_id: id, printer_id: printerId.value, preset_id: presetId.value, stock_item_id: stockItemId.value,
      pieces: meshFiles.value.filter((f) => selected.value.has(f.id)).map((f) => ({ fileId: f.id, relPath: f.rel_path })),
      est_amount: estimate.value?.estAmount ?? null, cost: estimate.value?.cost ?? null,
      result: printForm.result, notes: printForm.notes || null,
    },
  })
  if (photoFile.value) {
    const fd = new FormData()
    fd.append("photo", photoFile.value, photoFile.value.name)
    await $fetch(`/api/prints/${res.id}/photo`, { method: "POST", body: fd }).catch(() => {})
  }
  printForm.notes = ""
  photoFile.value = null
  await load()
}

</script>

<template>
  <div v-if="data" :style="paintStyle(paint)">
   <PhotoViewer v-if="viewing" :pictures="viewing.pictures" :start="viewing.start" @close="viewed" />
   <div class="colour"><div class="in">
    <nav class="crumbs">
      <NuxtLink :to="{ path: '/', query: { category: data.model.category || undefined, view: 'all' } }">{{ data.model.category ? categoryName(data.model.category) : t("browse.library") }}</NuxtLink>
      <NuxtLink v-if="data.model.license" :to="{ path: '/', query: { license: data.model.license } }">{{ data.model.license }}</NuxtLink>
      <NuxtLink v-if="!nobody(data.model.creator)" :to="{ path: '/', query: { ...(data.model.license ? { license: data.model.license } : {}), creator: data.model.creator } }">{{ data.model.creator }}</NuxtLink>
    </nav>

    <div class="top">
      <section class="show">
        <AssemblyViewer v-if="stage === '3d'" v-model:hidden="hidden" v-model:picked="picked" :parts="viewerParts" :pending="pending" :up="data.up" :tint="RESINS.find((r) => r[0] === resin)![1]" @stand="standUp" />
        <button v-else class="photo" :aria-label="t('viewer.open')" @click="viewing = { pictures: imageFiles.map((f) => ({ src: f.ext === '.gif' ? fileUrl(f) : f.large_url ?? fileUrl(f), name: f.rel_path })), start: photo, main: true }"><img :src="imageFiles[photo]!.large_url ?? fileUrl(imageFiles[photo]!)" :alt="imageFiles[photo]!.rel_path" /></button>
        <div v-if="stage === '3d' && parts.length" class="resins" role="group" :aria-label="t('model.resin')">
          <button v-for="[name, hex] in RESINS.slice(0, viewerParts.length > 1 ? 4 : 3)" :key="name" :class="name" :style="hex ? { background: hex } : undefined" :aria-pressed="resin === name" :aria-label="t(`model.resin.${name}`)" :title="t(`model.resin.${name}`)" @click="resin = name" />
        </div>
        <div v-if="imageFiles.length" class="film">
          <button v-if="parts.length" :aria-pressed="stage === '3d'" class="cube" @click="stage = '3d'">{{ t("model.stage3d") }}</button>
          <button v-for="(f, i) in imageFiles.slice(0, 24)" :key="f.id" :aria-pressed="stage === 'photos' && photo === i" :aria-label="t('peek.photo', { n: i + 1 })" @click="stage = 'photos'; photo = i"><img :src="f.thumb_url ?? fileUrl(f)" alt="" loading="lazy" /></button>
        </div>
      </section>

      <section class="facts">
        <h1>{{ data.model.name }}</h1>
        <p class="who">
          <NuxtLink v-if="data.model.license" :to="{ path: '/', query: { license: data.model.license } }">{{ data.model.license }}</NuxtLink>
          <NuxtLink v-if="!nobody(data.model.creator)" :to="{ path: '/', query: { creator: data.model.creator } }">{{ data.model.creator }}</NuxtLink>
          <span v-if="data.model.type" class="muted">{{ tType(data.model.type) }}</span>
        </p>
        <p v-if="data.model.missing_since" class="badge warn">{{ t("model.missing") }}</p>

        <div class="acts">
          <button class="primary" @click="queueNow">{{ t("peek.queue") }}</button>
          <button :aria-pressed="shortlist.has(id)" class="heart" @click="shortlist.toggle(id)"><AppIcon name="heart" :filled="shortlist.has(id)" /> {{ shortlist.has(id) ? t("choose.kept") : t("choose.keepShort") }}</button>
        </div>
        <p v-if="queueMessage" class="small" role="status"><NuxtLink v-if="queueMessage === t('queue.added')" to="/a-imprimer">{{ queueMessage }}</NuxtLink><span v-else class="badge bad">{{ queueMessage }}</span></p>

        <dl v-if="data.summary.measured">
          <div v-if="data.summary.dims"><dt>{{ t("summary.height") }}</dt><dd class="num">{{ Math.round(data.summary.dims[2]!) }} mm</dd></div>
          <div><dt>{{ t("summary.parts") }}</dt><dd class="num">{{ data.summary.parts }}</dd></div>
          <div v-if="data.summary.largest_part"><dt>{{ t("summary.largest") }}</dt><dd class="num">{{ data.summary.largest_part.map(Math.round).join(" × ") }} mm</dd></div>
        </dl>
        <table v-if="data.summary.printers.length" class="fits">
          <tbody>
            <tr v-for="p in data.summary.printers" :key="p.id">
              <td>{{ p.name }}</td>
              <td :class="p.fits ? 'ok' : 'bad'">{{ p.fits ? t("summary.fits") : t("summary.tooBig", { pct: Math.floor(p.max_scale * 100) }) }}</td>
              <td class="num">~{{ p.amount }} {{ p.unit }}<template v-if="p.cost != null">, {{ p.cost.toFixed(2) }} €</template></td>
            </tr>
          </tbody>
        </table>
        <p v-if="data.summary.measured" class="small muted">{{ t("summary.solid") }}<template v-if="data.summary.measured < data.summary.parts"> {{ t("summary.partial", { n: data.summary.measured, total: data.summary.parts }) }}</template></p>

        <p class="tags">
          <span v-if="data.model.completeness !== 'non vérifié'" class="badge" :class="data.model.completeness === 'complet' ? 'ok' : 'warn'">{{ tCompleteness(data.model.completeness) }}</span>
          <NuxtLink v-for="tag in data.tags" :key="tag" :to="{ path: '/', query: { tag } }" class="badge">#{{ tag }}</NuxtLink>
        </p>
        <p v-if="data.model.description" class="about">{{ data.model.description }}</p>
        <p v-if="data.model.source_url"><a :href="data.model.source_url" target="_blank" rel="noopener noreferrer">{{ t("model.source") }}</a></p>

        <div v-if="!data.model.held" class="lacks">
          <p v-if="data.lacks.length">{{ t("state.lacks", { what: data.lacks.map((l) => t(`lack.${l}`)).join(", ") }) }}</p>
          <label class="photo-add"><input type="file" accept="image/jpeg,image/png,image/webp" class="sr" :disabled="adding" @change="addPhoto" />{{ adding ? "…" : t("state.addPhoto") }}</label>
          <p v-if="data.web_photo" class="small from">{{ t("photo.from") }} <a :href="data.web_photo.page" target="_blank" rel="noopener noreferrer">{{ data.web_photo.site }}</a> <button class="small" @click="wrongPhoto">{{ t("photo.wrong") }}</button></p>
        </div>
        <div class="marks">
          <label><input type="checkbox" :checked="data.model.manual_status === 'verifie_complet'" @change="setStatus(data.model.manual_status === 'verifie_complet' ? null : 'verifie_complet')" />{{ t("status.verifiedComplete") }}</label>
          <label><input type="checkbox" :checked="data.model.manual_status === 'imprime_avec_succes'" @change="setStatus(data.model.manual_status === 'imprime_avec_succes' ? null : 'imprime_avec_succes')" />{{ t("status.printedSuccess") }}</label>
          <button v-if="!editing" class="ghost" @click="startEdit">{{ t("model.edit") }}</button>
        </div>
        <form v-if="editing" class="edit" @submit.prevent="saveEdit">
          <template v-if="!data.model.held">
            <label class="wide">{{ t("list.name") }}<input v-model="editForm.name" required maxlength="200" /></label>
            <label>{{ t("filter.category") }}<select v-model="editForm.category"><option v-for="c in categories" :key="c" :value="c">{{ categoryName(c) }}</option></select></label>
            <label>{{ t("filter.collection") }}<input v-model="editForm.collection" /></label>
          </template>
          <label>{{ t("filter.license") }}<input v-model="editForm.license" /></label>
          <label>{{ t("model.placeholderCharacter") }}<input v-model="editForm.character" /></label>
          <label>{{ t("filter.creator") }}<input v-model="editForm.creator" /></label>
          <label>{{ t("filter.type") }}<input v-model="editForm.type" /></label>
          <label class="wide">{{ t("model.placeholderTags") }}<input v-model="editForm.tags" /></label>
          <button class="primary">{{ t("model.saveLocked") }}</button>
          <button type="button" @click="editing = false">{{ t("common.cancel") }}</button>
        </form>
        <p v-if="editError" class="badge bad">{{ editError }}</p>
      </section>
    </div>

   </div></div>
   <main>
    <div class="seg under" role="tablist">
      <button role="tab" :aria-selected="tab === 'parts'" @click="tab = 'parts'">{{ t("model.tabParts") }} <span class="num muted">{{ meshFiles.length }}</span></button>
      <button role="tab" :aria-selected="tab === 'print'" @click="tab = 'print'">{{ t("model.tabPrint") }}</button>
      <button role="tab" :aria-selected="tab === 'history'" @click="tab = 'history'">{{ t("model.tabHistory", { n: data.prints.length }) }}</button>
    </div>

    <div v-if="tab !== 'history'" class="panel">
      <template v-if="tab === 'print'">
        <div class="row">
          <select v-model="printerId" :aria-label="t('model.printerPlaceholder')">
            <option :value="null">{{ t("model.printerPlaceholder") }}</option>
            <option v-for="p in printers" :key="p.id" :value="p.id">{{ p.name }} ({{ p.technology === "fdm" ? t("tech.fdm") : t("tech.resineShort") }})</option>
          </select>
          <select v-if="selectedPrinter" v-model="presetId" :aria-label="t('model.presetPlaceholder')">
            <option :value="null">{{ t("model.presetPlaceholder") }}</option>
            <option v-for="pr in selectedPrinter.presets" :key="pr.id" :value="pr.id">{{ pr.name }}</option>
          </select>
          <select v-if="selectedPrinter" v-model="stockItemId" :aria-label="t('model.materialPlaceholder')">
            <option :value="null">{{ t("model.materialPlaceholder") }}</option>
            <option v-for="s in availableStock" :key="s.id" :value="s.id">{{ s.manufacturer_name }} {{ s.material }} {{ s.color_name }} — {{ Math.round(s.remaining) }}{{ s.technology === "filament" ? " g" : " ml" }}</option>
          </select>
          <button class="primary" :disabled="!printerId || selected.size === 0 || estimating" @click="runEstimate">{{ estimating ? "…" : t("model.estimateBtn") }}</button>
          <button :disabled="selected.size === 0" @click="exportFiles">{{ t("model.exportBtn") }}</button>
        </div>
        <div v-if="estimate" class="block">
          <p class="big"><strong class="num">{{ estimate.estAmount ?? "?" }} {{ estimate.unit }}</strong><span v-if="estimate.estTimeMin" class="num">~{{ estimate.estTimeMin }} min</span><span v-if="estimate.cost != null" class="num">{{ estimate.cost.toFixed(2) }} €</span></p>
          <p v-if="estimate.stockWarning" class="badge bad">{{ t("estimate.stockWarning") }}</p>
          <p v-for="p in estimate.pieces" :key="p.fileId" class="small">
            <span class="badge" :class="p.fit === 'rentre' ? 'ok' : p.fit === 'rentre en tournant' ? 'warn' : p.fit === 'ne rentre pas' ? 'bad' : ''">{{ tFit(p.fit) }}</span> {{ p.relPath }}
            <span v-if="p.maxScale != null && p.maxScale < 1" class="muted">{{ t("model.maxScale", { pct: Math.round(p.maxScale * 100) }) }}</span>
          </p>
          <p class="small muted">{{ estimate.note }}</p>
        </div>
        <div class="block" data-testid="queue-add">
          <h2>{{ t("queue.addTitle") }}</h2>
          <div class="row">
            <select v-if="data.variants.length" v-model="queueVariant" :aria-label="t('queue.anyVariant')">
              <option :value="null">{{ t("queue.anyVariant") }}</option>
              <option v-for="v in data.variants" :key="v.id" :value="v.id">{{ v.name === "Racine" ? t("model.rootVariant") : v.name }}</option>
            </select>
            <input v-model="queueNote" maxlength="500" class="grow" :placeholder="t('queue.notePlaceholder')" :aria-label="t('queue.notePlaceholder')" />
            <button @click="queueNow">{{ t("queue.addBtn") }}</button>
          </div>
        </div>
        <div class="block">
          <h2>{{ t("model.iPrintedThis") }}</h2>
          <div class="row">
            <select v-model="printForm.result" :aria-label="t('model.thResult')">
              <option value="reussi">{{ tResult("reussi") }}</option><option value="rate">{{ tResult("rate") }}</option><option value="a_refaire">{{ tResult("a_refaire") }}</option>
            </select>
            <input v-model="printForm.notes" class="grow" :placeholder="t('model.notesPlaceholder')" :aria-label="t('model.notesPlaceholder')" />
            <label class="small muted">{{ t("model.photoLabel") }} <input type="file" accept="image/*" @change="photoFile = ($event.target as HTMLInputElement).files?.[0] ?? null" /></label>
            <button @click="recordPrint">{{ t("common.save") }}</button>
          </div>
        </div>
        <h2 class="block">{{ t("model.parts") }}</h2>
      </template>

      <div v-if="data.variants.length > 1 || leftOut.length" class="tabs">
        <button :aria-pressed="variantFilter === null" @click="variantFilter = null">{{ t("model.recommended") }}</button>
        <button v-for="v in data.variants.length > 1 ? data.variants : []" :key="v.id" :aria-pressed="variantFilter === v.name" @click="variantFilter = v.name">{{ v.name === "Racine" ? t("model.rootVariant") : v.name }}</button>
        <button :aria-pressed="variantFilter === ''" @click="variantFilter = ''">{{ t("model.allVariants") }}</button>
      </div>
      <ul v-if="variantFilter === null && leftOut.length" class="left small muted">
        <li v-for="l in leftOut" :key="l.why">{{ t(`left.${l.why}`, { n: l.names.length }) }} {{ l.names.slice(0, 6).join(", ") }}<template v-if="l.names.length > 6">…</template></li>
      </ul>
      <div class="scroll">
        <table>
          <thead><tr>
            <th><input type="checkbox" :checked="allSelected" :aria-label="t('model.selectAll')" @change="toggleAll" /></th>
            <th>{{ t("model.thFile") }}</th><th>{{ t("model.thDimensions") }}</th><th>{{ t("model.thVolume") }}</th><th></th>
          </tr></thead>
          <tbody>
            <tr v-for="f in visibleFiles" :key="f.id" :class="{ on: picked === f.id, off: hidden.has(f.id) }">
              <td><input type="checkbox" :checked="selected.has(f.id)" :aria-label="f.rel_path" @change="toggle(f.id)" /></td>
              <td class="name">{{ f.rel_path }}</td>
              <td class="num">{{ f.dims ? f.dims.join(" × ") : "—" }}</td>
              <td class="num">{{ f.volume_mm3 ? `${(f.volume_mm3 / 1000).toFixed(1)} cm³` : "—" }}</td>
              <td class="row-actions">
                <template v-if="f.preview_url">
                  <button class="ghost small" @click="picked = picked === f.id ? null : f.id; stage = '3d'">{{ t("model.locate") }}</button>
                  <button class="ghost small" @click="toggleHidden(f.id)">{{ hidden.has(f.id) ? t("model.show") : t("assembly.hide") }}</button>
                </template>
                <button v-if="VIEWABLE_EXTS.has(f.ext)" class="ghost small" @click="original = original?.id === f.id ? null : f">{{ original?.id === f.id ? t("model.close3d") : t("model.fullDetail") }}</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <StlViewer v-if="original" :key="original.id" :url="fileUrl(original)" :format="original.ext" />
    </div>

    <template v-else>
      <div v-if="!data.prints.length" class="blank"><strong>{{ t("model.noPrints") }}</strong>{{ t("model.noPrintsHint") }}</div>
      <template v-else>
        <div v-if="successPhotos.length" class="results" data-testid="success-photos">
          <button v-for="(p, i) in successPhotos" :key="p.id" class="proof" :aria-label="t('viewer.open')" @click="viewing = { pictures: successPhotos.map((x) => ({ src: `/api/prints/${x.id}/photo`, name: x.created_at.slice(0, 10) })), start: i }">
            <img :src="`/api/prints/${p.id}/photo`" :alt="t('model.successPhotoAlt', { date: p.created_at.slice(0, 10) })" loading="lazy" />
            <span class="small muted">{{ p.created_at.slice(0, 10) }}<template v-if="p.printer_name">, {{ p.printer_name }}</template></span>
          </button>
        </div>
        <div class="panel">
          <table>
            <thead><tr><th>{{ t("model.thDate") }}</th><th>{{ t("model.thPrinter") }}</th><th>{{ t("model.thResult") }}</th><th>{{ t("model.thMaterial") }}</th><th>{{ t("model.thCost") }}</th><th>{{ t("model.thNotes") }}</th></tr></thead>
            <tbody>
              <tr v-for="p in data.prints" :key="p.id">
                <td>{{ p.created_at.slice(0, 10) }}</td><td>{{ p.printer_name ?? "—" }}</td>
                <td><span class="badge" :class="p.result === 'reussi' ? 'ok' : p.result === 'rate' ? 'bad' : 'warn'">{{ tResult(p.result) }}</span></td>
                <td>{{ p.est_amount ?? "?" }}</td><td>{{ p.cost != null ? p.cost.toFixed(2) + " €" : "—" }}</td><td class="muted small">{{ p.notes ?? "" }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </template>

    <section v-if="more.length && moreOf" class="more">
      <h2><NuxtLink :to="{ path: '/', query: { [moreOf.key]: moreOf.value } }">{{ t("model.more", { name: moreOf.value }) }}</NuxtLink></h2>
      <div><ModelCard v-for="m in more" :key="m.id" :model="(m as any)" :subtitle="moreOf.key === 'license' && !nobody(m.creator) ? m.creator : ''" /></div>
    </section>
   </main>
  </div>
  <main v-else-if="gone"><h1>{{ gone }}</h1><p><NuxtLink to="/" class="primary">{{ t("common.home") }}</NuxtLink></p></main>
  <main v-else><p class="muted">{{ t("common.loading") }}</p></main>
</template>

<style scoped>
.colour { background: var(--ground); color: #fff; --text: #fff; --muted: rgb(255 255 255 / 0.78); --panel: rgb(0 0 0 / 0.34); --panel-2: rgb(0 0 0 / 0.34); --border: rgb(255 255 255 / 0.24); --accent: #fff; --on-accent: var(--ground); --accent-soft: rgb(255 255 255 / 0.2); --ok: #a4efb6; --warn: #ffd98a; --bad: #ffb9ae; }
.colour select option { color: #17141a; }
.in { max-width: 1800px; margin: 0 auto; padding: 0.4rem 3rem 2.6rem; }
.crumbs { display: flex; flex-wrap: wrap; font-weight: 500; }
.crumbs a { color: var(--muted); }
.crumbs a:hover { color: #fff; }
.crumbs a + a::before { content: "/"; margin: 0 0.5rem; opacity: 0.6; }
.top { display: grid; grid-template-columns: minmax(20rem, 1fr) minmax(0, 1.5fr); gap: 1rem 3rem; align-items: end; }
.facts { grid-area: 1 / 1; padding-top: 1.2rem; }
.show { grid-area: 1 / 2; position: relative; align-self: start; min-width: 0; }
.resins { position: absolute; right: 0; top: min(74vh, 780px); translate: 0 -100%; display: grid; gap: 0.55rem; padding-bottom: 0.4rem; }
.resins button { width: 2.6rem; height: 2.6rem; padding: 0; border: 3px solid var(--ground); outline: 2px solid transparent; }
.resins button[aria-pressed="true"] { outline-color: #fff; }
.resins .parts { background: conic-gradient(#7fa3f0 0 25%, #f0a48c 0 50%, #8ccfb4 0 75%, #e8c873 0); }
.photo { width: 100%; padding: 0; border: 0; background: none; cursor: zoom-in; display: grid; place-items: center; height: min(74vh, 780px); }
.proof { padding: 0; border: 0; background: none; border-radius: var(--r-m); cursor: zoom-in; }
.photo img { max-width: 100%; max-height: min(74vh, 780px); object-fit: contain; border-radius: var(--r-l); }
.film { display: flex; gap: 5px; margin-top: 0.6rem; overflow-x: auto; scrollbar-width: thin; padding: 3px; }
.film button { padding: 0; border: 0; border-radius: var(--r-m); width: 4rem; height: 4rem; flex: none; overflow: hidden; }
.film img { display: block; width: 100%; height: 100%; object-fit: cover; }
.film .cube { background: var(--resin); color: var(--ground); font-weight: 800; }
.film button[aria-pressed="true"] { outline: 3px solid var(--accent); }
.facts h1 { margin: 0 0 1rem; font-size: clamp(2.6rem, 5vw, 5rem); line-height: 0.95; }
.who { display: flex; flex-wrap: wrap; gap: 0.1rem 1rem; margin: 0 0 1.1rem; }
.acts { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.acts button { white-space: nowrap; min-height: 3.2rem; padding-inline: 1.6rem; font-size: 1.08rem; font-weight: 600; }
.heart { display: flex; align-items: center; gap: 0.4rem; }
.heart[aria-pressed="true"] { color: var(--accent); }
dl { margin: 1.3rem 0 0; }
dl div { display: flex; justify-content: space-between; gap: 1rem; padding: 0.5rem 0; border-top: 1px solid var(--border); }
dt { color: var(--muted); }
dd { margin: 0; font-weight: 600; }
.fits { border-top: 1px solid var(--border); }
.fits td { padding: 0.5rem 0.6rem 0.5rem 0; }
.fits td:last-child { text-align: right; padding-right: 0; }
.ok { color: var(--ok); } .bad { color: var(--bad); }
.tags { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.tags:empty { display: none; }
.about { white-space: pre-line; max-width: 65ch; }
.lacks { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; margin-top: 1rem; }
.lacks p { margin: 0; font-weight: 600; }
.lacks .from { font-weight: 400; flex-basis: 100%; }
.from button { margin-left: 0.5rem; }
.photo-add { position: relative; display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1.1rem; border-radius: 99px; background: var(--panel); font-weight: 600; cursor: pointer; }
.photo-add:focus-within { outline: 2px solid #fff; outline-offset: 2px; }
.marks { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem 1.2rem; margin-top: 1rem; padding-top: 0.9rem; border-top: 1px solid var(--border); }
.marks label { display: flex; gap: 0.4rem; align-items: center; }
.marks button { margin-left: auto; }
.edit > label { min-width: 0; }
.edit input, .edit select { width: 100%; min-width: 0; }
.edit { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.7rem; margin-top: 0.9rem; }
.edit label { display: grid; gap: 0.2rem; font-size: 0.86rem; color: var(--muted); }
.edit .wide { grid-column: 1 / -1; }
.under { margin-bottom: 0.9rem; max-width: 100%; overflow-x: auto; scrollbar-width: none; }
.under button { white-space: nowrap; }
.row { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
.grow { flex: 1; min-width: 200px; }
.block { margin-top: 1.1rem; border-top: 1px solid var(--border); padding-top: 1rem; }
.block h2 { margin-top: 0; font-size: 1.05rem; }
.big { display: flex; gap: 1.4rem; font-size: 1.35rem; margin: 0 0 0.6rem; }
.tabs { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-bottom: 0.7rem; }
.tabs button { color: var(--muted); padding: 0.3rem 0.75rem; }
.tabs button[aria-pressed="true"] { background: var(--accent-soft); color: var(--text); border-color: transparent; font-weight: 600; }
.left { margin: 0 0 0.8rem; padding-left: 1.1rem; overflow-wrap: anywhere; }
.scroll { overflow: auto; max-height: 34rem; }
.name { overflow-wrap: anywhere; min-width: 12rem; }
.row-actions { white-space: nowrap; text-align: right; }
tr.on { background: var(--accent-soft); }
tr.off .name { opacity: 0.5; text-decoration: line-through; }
.results { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 0.8rem; margin-bottom: 1rem; }
.results img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: var(--r-m); display: block; }
.more { margin-top: 2.4rem; }
.more > div { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 1rem; }
@media (max-width: 1050px) { .top { grid-template-columns: minmax(0, 1fr); } .facts, .show { grid-area: auto; } .facts { padding-top: 0; } .photo { height: 52vh; } }
@media (max-width: 900px) { .in { padding: 0.2rem 1.1rem 1.8rem; } .resins { top: 52vh; } .more > div { grid-template-columns: repeat(2, minmax(0, 1fr)); } .edit { grid-template-columns: 1fr; } }
</style>
