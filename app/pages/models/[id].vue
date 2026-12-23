<script setup lang="ts">
import { defaultGroup } from "~~/shared/assembly"
import type { Up } from "~~/shared/assembly"

interface FileRow { id: number; rel_path: string; ext: string; size: number; is_image: number; variant_name: string | null; dims: [number, number, number] | null; volume_mm3: number | null; bbox: any; preview_url: string | null; geometry_done: number }
interface Variant { id: number; name: string; kind: string }
interface PrintRow { id: number; result: string; notes: string | null; est_amount: number | null; cost: number | null; printer_name: string | null; created_at: string; photo_path: string | null }
interface Summary { parts: number; measured: number; in_place: boolean; dims: number[] | null; largest_part: number[] | null; volume_cm3: number; printers: Array<{ id: number; name: string; fits: boolean; max_scale: number; amount: number; unit: string; cost: number | null; enough: boolean | null }> }
interface Printer { id: number; name: string; technology: string; presets: Array<{ id: number; name: string }> }

// Formats affichables dans la visionneuse client (three.js).
const VIEWABLE_EXTS = new Set([".stl", ".obj"])

const { t, tCompleteness, tType, tFit, tResult } = useI18n()

const route = useRoute()
const id = Number(route.params.id)

const data = ref<{ model: Record<string, any>; up: Up; tags: string[]; variants: Variant[]; files: FileRow[]; prints: PrintRow[]; summary: Summary } | null>(null)
const printers = ref<Printer[]>([])
const stock = ref<Array<Record<string, any>>>([])

// Manual edit (locked on the robot side)
const editing = ref(false)
const editForm = reactive({ license: "", character: "", creator: "", type: "", tags: "" })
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
const original = ref<FileRow | null>(null) // full-detail view of one part
function fileUrl(f: FileRow): string {
  return `/api/file?path=${encodeURIComponent((data.value!.model.path as string) + "/" + f.rel_path)}`
}
const shortlist = useShortlist()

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

async function load() {
  data.value = await $fetch(`/api/models/${id}`)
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
  await load()
  if (!parts.value.length && imageFiles.value.length) stage.value = "photos"
  shortlist.load()
  prepare()
})

function toggle(fileId: number) {
  const s = new Set(selected.value)
  s.has(fileId) ? s.delete(fileId) : s.add(fileId)
  selected.value = s
}

const meshFiles = computed(() => (data.value?.files ?? []).filter((f) => !f.is_image))
const imageFiles = computed(() => (data.value?.files ?? []).filter((f) => f.is_image))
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
const viewerParts = computed(() => parts.value.map((f) => ({ id: f.id, name: f.rel_path.split("/").pop()!, bbox: f.bbox, preview_url: f.preview_url })))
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
  editing.value = false
  await load()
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
  const blob = await $fetch<Blob>("/api/export", { method: "POST", body: { modelId: id, filePaths: paths }, responseType: "blob" })
  const disposition = "attachment"
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `atelier-model${id}.zip`
  a.style.display = "none"
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  void disposition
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
  <main v-if="data">
    <p><NuxtLink to="/">{{ t("model.backToLibrary") }}</NuxtLink></p>

    <div class="top">
      <!-- The model itself -->
      <section>
        <div v-if="parts.length && imageFiles.length" class="tabs" role="group">
          <button :aria-pressed="stage === '3d'" @click="stage = '3d'">{{ t("model.stage3d") }}</button>
          <button :aria-pressed="stage === 'photos'" @click="stage = 'photos'">{{ t("model.stagePhotos", { n: imageFiles.length }) }}</button>
        </div>
        <AssemblyViewer v-if="stage === '3d'" v-model:hidden="hidden" v-model:picked="picked" :parts="viewerParts" :pending="pending" :up="data.up" @stand="standUp" />
        <div v-else class="photos">
          <a v-for="f in imageFiles" :key="f.id" :href="fileUrl(f)" target="_blank" rel="noopener"><img :src="fileUrl(f)" :alt="f.rel_path" loading="lazy" /></a>
        </div>
      </section>

      <!-- What it is, what it takes -->
      <section>
        <h1>{{ data.model.name }}</h1>
        <p class="facts muted">
          <NuxtLink v-if="data.model.license" :to="{ path: '/', query: { license: data.model.license } }">{{ data.model.license }}</NuxtLink>
          <NuxtLink :to="{ path: '/', query: { creator: data.model.creator } }">{{ data.model.creator }}</NuxtLink>
          <span v-if="data.model.character_name && data.model.character_name !== data.model.name">{{ data.model.character_name }}</span>
          <span v-if="data.model.type">{{ tType(data.model.type) }}</span>
        </p>
        <p class="facts">
          <span v-if="data.model.completeness !== 'non vérifié'" class="badge" :class="data.model.completeness === 'complet' ? 'ok' : 'warn'">{{ tCompleteness(data.model.completeness) }}</span>
          <NuxtLink v-for="tag in data.tags" :key="tag" :to="{ path: '/', query: { tag } }" class="badge">#{{ tag }}</NuxtLink>
          <button v-if="!editing" class="ghost small" @click="startEdit">{{ t("model.edit") }}</button>
        </p>
      <div v-if="editing" class="edit">
        <input v-model="editForm.license" :placeholder="t('model.placeholderLicense')" />
        <input v-model="editForm.character" :placeholder="t('model.placeholderCharacter')" />
        <input v-model="editForm.creator" :placeholder="t('model.placeholderCreator')" />
        <input v-model="editForm.type" :placeholder="t('model.placeholderType')" />
        <input v-model="editForm.tags" :placeholder="t('model.placeholderTags')" />
        <button class="primary" @click="saveEdit">{{ t("model.saveLocked") }}</button>
        <button @click="editing = false">{{ t("common.cancel") }}</button>
      </div>
        <p v-if="editError" class="badge bad">{{ editError }}</p>
        <p v-if="data.model.missing_since" class="badge warn">{{ t("model.missing") }}</p>

        <dl v-if="data.summary.measured" class="summary">
          <div v-if="data.summary.dims"><dt>{{ t("summary.height") }}</dt><dd>{{ Math.round(data.summary.dims[2]!) }} mm</dd></div>
          <div><dt>{{ t("summary.parts") }}</dt><dd>{{ data.summary.parts }}</dd></div>
          <div v-if="data.summary.largest_part"><dt>{{ t("summary.largest") }}</dt><dd>{{ data.summary.largest_part.map(Math.round).join(" × ") }} mm</dd></div>
        </dl>
        <table v-if="data.summary.printers.length" class="fits">
          <tbody>
            <tr v-for="p in data.summary.printers" :key="p.id">
              <td>{{ p.name }}</td>
              <td><span class="badge" :class="p.fits ? 'ok' : 'bad'">{{ p.fits ? t("summary.fits") : t("summary.tooBig", { pct: Math.floor(p.max_scale * 100) }) }}</span></td>
              <td>~{{ p.amount }} {{ p.unit }}<template v-if="p.cost != null"> · {{ p.cost.toFixed(2) }} €</template></td>
            </tr>
          </tbody>
        </table>
        <p v-if="data.summary.measured" class="small muted">
          {{ t("summary.solid") }}<template v-if="data.summary.measured < data.summary.parts"> {{ t("summary.partial", { n: data.summary.measured, total: data.summary.parts }) }}</template>
        </p>

        <p class="actions">
          <button :aria-pressed="shortlist.has(id)" @click="shortlist.toggle(id)">{{ shortlist.has(id) ? "♥ " + t("choose.kept") : "♡ " + t("choose.keepShort") }}</button>
          <a href="#print" class="jump">{{ t("model.printPanel") }}</a>
        </p>
        <p v-if="data.model.description" style="white-space: pre-line">{{ data.model.description }}</p>
        <p v-if="data.model.source_url"><a :href="data.model.source_url" target="_blank" rel="noopener noreferrer">{{ t("model.source") }}</a></p>
      <p class="small muted" style="margin-bottom: 0">
        {{ t("model.statusLabel") }}
        <button v-if="data.model.manual_status !== 'verifie_complet'" @click="setStatus('verifie_complet')">{{ t("model.markVerifiedComplete") }}</button>
        <button v-else @click="setStatus(null)">{{ t("model.unmarkVerifiedComplete") }}</button>
        <button v-if="data.model.manual_status !== 'imprime_avec_succes'" @click="setStatus('imprime_avec_succes')">{{ t("model.markPrintedSuccess") }}</button>
        <button v-else @click="setStatus(null)">{{ t("model.unmarkPrintedSuccess") }}</button>
      </p>
      </section>
    </div>

    <!-- Parts + Print -->
    <div class="panel">
      <h2 style="margin-top: 0">{{ t("model.parts") }}</h2>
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
              <td>{{ f.dims ? f.dims.join(" × ") : "—" }}</td>
              <td>{{ f.volume_mm3 ? `${(f.volume_mm3 / 1000).toFixed(1)} cm³` : "—" }}</td>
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

      <!-- Panneau Imprimer -->
      <div id="print" style="margin-top: 1rem; border-top: 1px solid var(--border); padding-top: 1rem; scroll-margin-top: 4rem">
        <h2 style="margin-top: 0">{{ t("model.printPanel") }}</h2>
        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center">
          <select v-model="printerId">
            <option :value="null">{{ t("model.printerPlaceholder") }}</option>
            <option v-for="p in printers" :key="p.id" :value="p.id">{{ p.name }} ({{ p.technology === "fdm" ? t("tech.fdm") : t("tech.resineShort") }})</option>
          </select>
          <select v-if="selectedPrinter" v-model="presetId">
            <option :value="null">{{ t("model.presetPlaceholder") }}</option>
            <option v-for="pr in selectedPrinter.presets" :key="pr.id" :value="pr.id">{{ pr.name }}</option>
          </select>
          <select v-if="selectedPrinter" v-model="stockItemId">
            <option :value="null">{{ t("model.materialPlaceholder") }}</option>
            <option v-for="s in availableStock" :key="s.id" :value="s.id">{{ s.manufacturer_name }} {{ s.material }} {{ s.color_name }} — {{ Math.round(s.remaining) }}{{ s.technology === "filament" ? " g" : " ml" }}</option>
          </select>
          <button class="primary" :disabled="!printerId || selected.size === 0 || estimating" @click="runEstimate">
            {{ estimating ? "…" : t("model.estimateBtn") }}
          </button>
          <button :disabled="selected.size === 0" @click="exportFiles">{{ t("model.exportBtn") }}</button>
        </div>

        <div v-if="estimate" style="margin-top: 0.8rem">
          <p v-for="p in estimate.pieces" :key="p.fileId" class="small">
            {{ p.relPath }} —
            <span :class="p.fit === 'rentre' ? 'badge ok' : p.fit === 'rentre en tournant' ? 'badge warn' : p.fit === 'ne rentre pas' ? 'badge bad' : 'badge'">{{ tFit(p.fit) }}</span>
            <span v-if="p.maxScale != null && p.maxScale < 1" class="muted"> {{ t("model.maxScale", { pct: Math.round(p.maxScale * 100) }) }}</span>
          </p>
          <p>
            <strong>{{ estimate.estAmount ?? "?" }} {{ estimate.unit }}</strong>
            <span v-if="estimate.estTimeMin"> · ~{{ estimate.estTimeMin }} min</span>
            <span v-if="estimate.cost != null"> · {{ estimate.cost.toFixed(2) }} €</span>
          </p>
          <p v-if="estimate.stockWarning" class="badge bad">{{ t("estimate.stockWarning") }}</p>
          <p class="small muted">{{ estimate.note }}</p>
        </div>

        <!-- Print queue -->
        <div style="margin-top: 0.8rem; border-top: 1px solid var(--border); padding-top: 0.8rem" data-testid="queue-add">
          <strong>{{ t("queue.addTitle") }}</strong>
          <div style="display: flex; gap: 0.5rem; margin-top: 0.4rem; flex-wrap: wrap; align-items: center">
            <select v-if="data.variants.length" v-model="queueVariant">
              <option :value="null">{{ t("queue.anyVariant") }}</option>
              <option v-for="v in data.variants" :key="v.id" :value="v.id">{{ v.name }}</option>
            </select>
            <input v-model="queueNote" maxlength="500" :placeholder="t('queue.notePlaceholder')" style="flex: 1; min-width: 200px" />
            <button @click="addToQueue">{{ t("queue.addBtn") }}</button>
            <NuxtLink v-if="queueMessage === t('queue.added')" to="/a-imprimer" class="small">{{ queueMessage }} →</NuxtLink>
            <span v-else-if="queueMessage" class="small badge bad">{{ queueMessage }}</span>
          </div>
        </div>

        <!-- “I printed this” -->
        <div style="margin-top: 0.8rem; border-top: 1px solid var(--border); padding-top: 0.8rem">
          <strong>{{ t("model.iPrintedThis") }}</strong>
          <div style="display: flex; gap: 0.5rem; margin-top: 0.4rem; flex-wrap: wrap">
            <select v-model="printForm.result">
              <option value="reussi">{{ tResult("reussi") }}</option>
              <option value="rate">{{ tResult("rate") }}</option>
              <option value="a_refaire">{{ tResult("a_refaire") }}</option>
            </select>
            <input v-model="printForm.notes" :placeholder="t('model.notesPlaceholder')" style="flex: 1; min-width: 200px" />
            <label class="small muted" style="display: flex; align-items: center; gap: 0.4rem">
              {{ t("model.photoLabel") }}
              <input type="file" accept="image/*" @change="photoFile = ($event.target as HTMLInputElement).files?.[0] ?? null" />
            </label>
            <button @click="recordPrint">{{ t("common.save") }}</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Photos of successful prints -->
    <div v-if="successPhotos.length" class="panel" data-testid="success-photos">
      <h2 style="margin-top: 0">{{ t("model.successPhotos") }}</h2>
      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 0.6rem">
        <a v-for="p in successPhotos" :key="p.id" :href="`/api/prints/${p.id}/photo`" target="_blank" rel="noopener" style="display: block">
          <img :src="`/api/prints/${p.id}/photo`" :alt="t('model.successPhotoAlt', { date: p.created_at.slice(0, 10) })" loading="lazy"
               style="width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 8px" />
          <span class="small muted">{{ p.created_at.slice(0, 10) }}<template v-if="p.printer_name"> · {{ p.printer_name }}</template></span>
        </a>
      </div>
    </div>

    <!-- Model history -->
    <div v-if="data.prints.length" class="panel">
      <h2 style="margin-top: 0">{{ t("model.printHistory") }}</h2>
      <table>
        <thead><tr><th>{{ t("model.thDate") }}</th><th>{{ t("model.thPrinter") }}</th><th>{{ t("model.thResult") }}</th><th>{{ t("model.thMaterial") }}</th><th>{{ t("model.thCost") }}</th><th>{{ t("model.thNotes") }}</th></tr></thead>
        <tbody>
          <tr v-for="p in data.prints" :key="p.id">
            <td>{{ p.created_at.slice(0, 10) }}</td>
            <td>{{ p.printer_name ?? "—" }}</td>
            <td><span class="badge" :class="p.result === 'reussi' ? 'ok' : p.result === 'rate' ? 'bad' : 'warn'">{{ tResult(p.result) }}</span></td>
            <td>{{ p.est_amount ?? "?" }}</td>
            <td>{{ p.cost != null ? p.cost.toFixed(2) + " €" : "—" }}</td>
            <td class="muted small">{{ p.notes ?? "" }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </main>
  <main v-else><p style="padding: 2rem">{{ t("common.loading") }}</p></main>
</template>

<style scoped>
.top { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(300px, 1fr); gap: 1.8rem; margin-bottom: 1.4rem; align-items: start; }
.top h1 { margin-top: 0; overflow-wrap: anywhere; }
.facts { display: flex; flex-wrap: wrap; gap: 0.3rem 0.9rem; align-items: center; margin: 0 0 0.7rem; }
.tabs { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-bottom: 0.7rem; }
.tabs button { color: var(--muted); padding: 0.3rem 0.75rem; }
.tabs button[aria-pressed="true"], .actions button[aria-pressed="true"] { background: var(--accent-soft); color: var(--text); border-color: transparent; font-weight: 600; }
.photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 0.6rem; }
.photos img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 8px; display: block; }
.edit { display: grid; gap: 0.5rem; margin-bottom: 1rem; }
.summary { display: flex; flex-wrap: wrap; gap: 0.6rem 1.8rem; margin: 1rem 0 0.6rem; }
.summary dt { font-size: 0.8rem; color: var(--muted); }
.summary dd { margin: 0; font-size: 1.2rem; font-weight: 650; font-variant-numeric: tabular-nums; }
.fits td { padding: 0.35rem 0.6rem 0.35rem 0; }
.actions { display: flex; gap: 0.8rem; align-items: center; }
.jump { padding: 0.45rem 0.9rem; border-radius: 6px; background: var(--accent); color: var(--on-accent); font-weight: 600; text-decoration: none; }
.left { margin: 0 0 0.8rem; padding-left: 1.1rem; overflow-wrap: anywhere; }
.scroll { overflow: auto; max-height: 32rem; }
.name { overflow-wrap: anywhere; min-width: 12rem; }
.row-actions { white-space: nowrap; text-align: right; }
tr.on { background: var(--accent-soft); }
tr.off .name { opacity: 0.5; text-decoration: line-through; }
@media (max-width: 900px) { .top { grid-template-columns: minmax(0, 1fr); } }
</style>
