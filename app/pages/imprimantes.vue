<script setup lang="ts">
interface Preset { id: number; name: string; settings_json: string }
interface PrinterRow { id: number; name: string; technology: string; volume_x: number; volume_y: number; volume_z: number; slicer: string | null; presets: Preset[] }

const { t } = useI18n()

const printers = ref<PrinterRow[]>([])
const loaded = ref(false)
const showAdd = ref(false)
const form = reactive({ name: "", technology: "fdm", volume_x: "", volume_y: "", volume_z: "", slicer: "" })

// Model catalog: pre-fills the form on selection.
interface CatalogEntry { name: string; technology: string; volume_x: number; volume_y: number; volume_z: number; slicer: string }
const catalog = ref<CatalogEntry[]>([])
const catalogChoice = ref("")

function applyCatalog() {
  const entry = catalog.value.find((c) => c.name === catalogChoice.value)
  if (!entry) return
  form.name = entry.name
  form.technology = entry.technology
  form.volume_x = String(entry.volume_x)
  form.volume_y = String(entry.volume_y)
  form.volume_z = String(entry.volume_z)
  form.slicer = entry.slicer
}
const presetForms = reactive<Record<number, { name: string; layerHeight: string; secPerLayer: string }>>({})

async function load() {
  const list = await $fetch<PrinterRow[]>("/api/printers")
  // Before the list: each printer's form must exist when it is drawn.
  for (const p of list) presetForms[p.id] ??= { name: "", layerHeight: "", secPerLayer: "" }
  printers.value = list
  loaded.value = true
  catalog.value = await $fetch("/api/printers/catalog").catch(() => [])
}
onMounted(load)

async function addPrinter() {
  if (!form.name || !form.volume_x) return
  await $fetch("/api/printers", {
    method: "POST",
    body: { name: form.name, technology: form.technology, volume_x: Number(form.volume_x), volume_y: Number(form.volume_y), volume_z: Number(form.volume_z), slicer: form.slicer || null },
  })
  showAdd.value = false
  form.name = ""; form.volume_x = ""; form.volume_y = ""; form.volume_z = ""; form.slicer = ""
  await load()
}

async function removePrinter(id: number) {
  if (!confirm(t("printers.deleteConfirm"))) return
  await $fetch(`/api/printers/${id}`, { method: "DELETE" })
  await load()
}

async function addPreset(printerId: number) {
  const f = presetForms[printerId]
  if (!f?.name) return
  await $fetch("/api/presets", {
    method: "POST",
    body: { printer_id: printerId, name: f.name, settings: { layerHeight: Number(f.layerHeight) || undefined, secPerLayer: Number(f.secPerLayer) || undefined } },
  })
  f.name = ""; f.layerHeight = ""; f.secPerLayer = ""
  await load()
}

async function removePreset(id: number) {
  await $fetch(`/api/presets/${id}`, { method: "DELETE" })
  await load()
}
const biggest = computed(() => Math.max(1, ...printers.value.flatMap((p) => [p.volume_x, p.volume_y, p.volume_z])))
function describe(json: string) {
  try {
    const s = JSON.parse(json)
    return [s.layerHeight && `${s.layerHeight} mm`, s.secPerLayer && `${s.secPerLayer} s`].filter(Boolean).join(", ")
  } catch { return "" }
}
</script>

<template>
  <main>
    <div class="head"><h1>{{ t("printers.title") }}</h1><button v-if="loaded && !showAdd" class="primary" @click="showAdd = true">{{ t("printers.addPrinter") }}</button></div>

    <form v-if="showAdd" class="panel add" @submit.prevent="addPrinter">
      <label class="wide">{{ t("printers.catalogPlaceholder") }}
        <select v-model="catalogChoice" @change="applyCatalog"><option value="">—</option><option v-for="c in catalog" :key="c.name" :value="c.name">{{ c.name }} ({{ c.technology === "fdm" ? t("tech.fdm") : t("tech.resineShort") }})</option></select>
      </label>
      <label class="wide">{{ t("printers.namePlaceholder") }}<input v-model="form.name" required /></label>
      <label>{{ t("filter.type") }}<select v-model="form.technology"><option value="fdm">{{ t("tech.fdm") }}</option><option value="resine">{{ t("tech.resineFull") }}</option></select></label>
      <label>{{ t("printers.volumeX") }}<input v-model="form.volume_x" type="number" min="1" required /></label>
      <label>{{ t("printers.volumeY") }}<input v-model="form.volume_y" type="number" min="1" required /></label>
      <label>{{ t("printers.volumeZ") }}<input v-model="form.volume_z" type="number" min="1" required /></label>
      <label>{{ t("printers.slicerPlaceholder") }}<input v-model="form.slicer" /></label>
      <div class="wide"><button class="primary">{{ t("common.add") }}</button> <button type="button" @click="showAdd = false">{{ t("common.cancel") }}</button></div>
    </form>

    <div v-if="loaded && !printers.length && !showAdd" class="blank"><strong>{{ t("printers.blank") }}</strong>{{ t("printers.blankHint") }}</div>

    <div class="machines">
      <article v-for="p in printers" :key="p.id" class="panel">
        <BuildVolume :x="p.volume_x" :y="p.volume_y" :z="p.volume_z" :max="biggest" />
        <div>
          <h2>{{ p.name }}</h2>
          <p class="muted">{{ p.technology === "fdm" ? t("tech.fdm") : t("tech.resineFull") }}</p>
          <dl>
            <div><dt>{{ t("printers.volume") }}</dt><dd class="num">{{ p.volume_x }} × {{ p.volume_y }} × {{ p.volume_z }} mm</dd></div>
            <div v-if="p.slicer"><dt>Slicer</dt><dd>{{ p.slicer }}</dd></div>
          </dl>
          <h3>{{ t("printers.presetsTitle") }}</h3>
          <ul v-if="p.presets.length"><li v-for="pr in p.presets" :key="pr.id"><strong>{{ pr.name }}</strong> <span class="muted num">{{ describe(pr.settings_json) }}</span><button class="ghost" :aria-label="t('common.delete')" @click="removePreset(pr.id)"><AppIcon name="close" :size="14" /></button></li></ul>
          <p v-else class="muted small">{{ t("printers.noPresets") }}</p>
          <form class="preset" @submit.prevent="addPreset(p.id)">
            <input v-model="presetForms[p.id]!.name" :placeholder="t('printers.presetNamePlaceholder')" :aria-label="t('printers.presetNamePlaceholder')" />
            <input v-model="presetForms[p.id]!.layerHeight" type="number" step="0.01" :placeholder="p.technology === 'fdm' ? t('printers.layerHeightFdm') : t('printers.layerHeightResin')" :aria-label="t('printers.layerHeightFdm')" />
            <input v-if="p.technology === 'resine'" v-model="presetForms[p.id]!.secPerLayer" type="number" :placeholder="t('printers.secPerLayer')" :aria-label="t('printers.secPerLayer')" />
            <button>{{ t("common.add") }}</button>
          </form>
          <button class="ghost gone" @click="removePrinter(p.id)">{{ t("common.delete") }}</button>
        </div>
      </article>
    </div>
  </main>
</template>

<style scoped>
.head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin-bottom: 1.2rem; }
.head h1 { margin: 0; }
.machines { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(34rem, 100%), 1fr)); gap: 1rem; }
.machines article { display: grid; grid-template-columns: 13rem minmax(0, 1fr); gap: 1.3rem; align-items: start; margin: 0; }
h2 { margin: 0; font-size: 1.3rem; } h2 + p { margin: 0.1rem 0 0.7rem; }
h3 { font-size: 0.95rem; margin: 1rem 0 0.3rem; }
dl { margin: 0; } dl div { display: flex; justify-content: space-between; gap: 1rem; padding: 0.35rem 0; border-top: 1px solid var(--border); } dt { color: var(--muted); } dd { margin: 0; font-weight: 560; white-space: nowrap; }
ul { list-style: none; margin: 0; padding: 0; } li { display: flex; align-items: center; gap: 0.6rem; } li button { margin-left: auto; }
.preset { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.4rem; } .preset input { flex: 1; min-width: 7.5rem; } .preset input:first-child { flex-basis: 100%; }
.gone { margin: 0.8rem 0 0 -0.6rem; } .gone:hover { color: var(--bad); }
.add { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 0.8rem; } .add label { display: grid; gap: 0.2rem; font-size: 0.86rem; color: var(--muted); } .wide { grid-column: 1 / -1; } .add label.wide { max-width: 26rem; }
@media (max-width: 600px) { .machines article { grid-template-columns: 1fr; } }
</style>
