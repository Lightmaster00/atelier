<script setup lang="ts">
interface FileRow { id: number; rel_path: string; ext: string; size: number; is_image: number; variant_name: string | null; dims: [number, number, number] | null; volume_mm3: number | null }
interface Variant { id: number; name: string; kind: string }
interface PrintRow { id: number; result: string; notes: string | null; est_amount: number | null; cost: number | null; printer_name: string | null; created_at: string; photo_path: string | null }
interface Printer { id: number; name: string; technology: string; presets: Array<{ id: number; name: string }> }

// Formats affichables dans la visionneuse client (three.js).
const VIEWABLE_EXTS = new Set([".stl", ".obj"])

const { t, tCompleteness, tType, tFit, tResult } = useI18n()

const route = useRoute()
const id = Number(route.params.id)

const data = ref<{ model: Record<string, any>; tags: string[]; variants: Variant[]; files: FileRow[]; prints: PrintRow[] } | null>(null)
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

// 3D viewer: file selected for preview
const viewerFile = ref<FileRow | null>(null)
function viewerUrl(f: FileRow): string {
  return `/api/file?path=${encodeURIComponent((data.value!.model.path as string) + "/" + f.rel_path)}`
}

const variantFilter = ref<string>("") // "" = toutes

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
onMounted(load)

function toggle(fileId: number) {
  const s = new Set(selected.value)
  s.has(fileId) ? s.delete(fileId) : s.add(fileId)
  selected.value = s
}

const meshFiles = computed(() => (data.value?.files ?? []).filter((f) => !f.is_image))
const imageFiles = computed(() => (data.value?.files ?? []).filter((f) => f.is_image))
const visibleFiles = computed(() =>
  variantFilter.value ? meshFiles.value.filter((f) => (f.variant_name ?? "Racine") === variantFilter.value) : meshFiles.value,
)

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
  stock.value.filter((s) => !selectedPrinter.value || s.technology === selectedPrinter.value.technology),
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

    <!-- Header: name + editable metadata -->
    <div class="panel">
      <h1 style="margin-top: 0">{{ data.model.name }}</h1>
      <div v-if="!editing" style="display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center">
        <span v-if="data.model.license" class="badge">{{ data.model.license }}</span>
        <span v-if="data.model.character_name" class="badge">{{ data.model.character_name }}</span>
        <span class="badge">{{ data.model.creator }}</span>
        <span v-if="data.model.type" class="badge">{{ tType(data.model.type) }}</span>
        <span class="badge" :class="data.model.completeness === 'complet' ? 'ok' : data.model.completeness.startsWith('incomplet') || data.model.completeness === 'probablement incomplet' ? 'warn' : ''">
          {{ tCompleteness(data.model.completeness) }}
        </span>
        <NuxtLink v-for="tag in data.tags" :key="tag" :to="{ path: '/', query: { tag } }" class="badge">#{{ tag }}</NuxtLink>
        <button @click="startEdit">{{ t("model.edit") }}</button>
      </div>
      <div v-else style="display: flex; gap: 0.5rem; flex-wrap: wrap">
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
      <p v-if="data.model.description" style="white-space: pre-line">{{ data.model.description }}</p>
      <p v-if="data.model.source_url"><a :href="data.model.source_url" target="_blank" rel="noopener noreferrer">{{ t("model.source") }}</a></p>
      <p class="small muted" style="margin-bottom: 0">
        {{ t("model.statusLabel") }}
        <button v-if="data.model.manual_status !== 'verifie_complet'" @click="setStatus('verifie_complet')">{{ t("model.markVerifiedComplete") }}</button>
        <button v-else @click="setStatus(null)">{{ t("model.unmarkVerifiedComplete") }}</button>
        <button v-if="data.model.manual_status !== 'imprime_avec_succes'" @click="setStatus('imprime_avec_succes')">{{ t("model.markPrintedSuccess") }}</button>
        <button v-else @click="setStatus(null)">{{ t("model.unmarkPrintedSuccess") }}</button>
      </p>
    </div>

    <!-- Galerie -->
    <div v-if="imageFiles.length" class="panel">
      <h2 style="margin-top: 0">{{ t("model.packImages") }}</h2>
      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap">
        <a v-for="f in imageFiles" :key="f.id" :href="`/api/file?path=${encodeURIComponent(data.model.path + '/' + f.rel_path)}`" target="_blank">
          <img :src="`/api/file?path=${encodeURIComponent(data.model.path + '/' + f.rel_path)}`" style="height: 120px; border-radius: 8px" loading="lazy" />
        </a>
      </div>
    </div>

    <!-- Parts + Print -->
    <div class="panel">
      <h2 style="margin-top: 0">{{ t("model.parts") }}</h2>
      <div v-if="data.variants.length > 1" style="display: flex; gap: 0.4rem; flex-wrap: wrap; margin-bottom: 0.6rem">
        <button :class="{ primary: variantFilter === '' }" @click="variantFilter = ''">{{ t("model.allVariants") }}</button>
        <button v-for="v in data.variants" :key="v.id" :class="{ primary: variantFilter === v.name }" @click="variantFilter = v.name">{{ v.name }}</button>
      </div>

      <table>
        <thead><tr><th></th><th>{{ t("model.thFile") }}</th><th>{{ t("model.thVariant") }}</th><th>{{ t("model.thDimensions") }}</th><th>{{ t("model.thVolume") }}</th><th></th></tr></thead>
        <tbody>
          <tr v-for="f in visibleFiles" :key="f.id">
            <td><input type="checkbox" :checked="selected.has(f.id)" @change="toggle(f.id)" /></td>
            <td>{{ f.rel_path }}</td>
            <td class="muted">{{ f.variant_name ?? t("model.rootVariant") }}</td>
            <td>{{ f.dims ? f.dims.join(" × ") : "—" }}</td>
            <td>{{ f.volume_mm3 ? `${(f.volume_mm3 / 1000).toFixed(1)} cm³` : "—" }}</td>
            <td><button v-if="VIEWABLE_EXTS.has(f.ext)" class="small" @click="viewerFile = viewerFile?.id === f.id ? null : f">{{ viewerFile?.id === f.id ? t("model.close3d") : t("model.view3d") }}</button></td>
          </tr>
        </tbody>
      </table>

      <div v-if="viewerFile && VIEWABLE_EXTS.has(viewerFile.ext)" style="margin-top: 0.8rem">
        <StlViewer :key="viewerFile.id" :url="viewerUrl(viewerFile)" :format="viewerFile.ext" />
      </div>

      <!-- Panneau Imprimer -->
      <div style="margin-top: 1rem; border-top: 1px solid var(--border); padding-top: 1rem">
        <h2>{{ t("model.printPanel") }}</h2>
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
            <option v-for="s in availableStock" :key="s.id" :value="s.id">{{ s.manufacturer_name }} {{ s.material }} {{ s.color_name }} — {{ Math.round(s.remaining) }}{{ s.technology === "fdm" ? " g" : " ml" }}</option>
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