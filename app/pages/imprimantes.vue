<script setup lang="ts">
interface Preset { id: number; name: string; settings_json: string }
interface PrinterRow { id: number; name: string; technology: string; volume_x: number; volume_y: number; volume_z: number; slicer: string | null; presets: Preset[] }

const { t } = useI18n()

const printers = ref<PrinterRow[]>([])
const showAdd = ref(false)
const form = reactive({ name: "", technology: "fdm", volume_x: "", volume_y: "", volume_z: "", slicer: "" })

// Catalogue de modèles : préremplit le formulaire à la sélection.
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
  printers.value = await $fetch("/api/printers")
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
</script>

<template>
  <main v-if="printers">
    <h1>{{ t("printers.title") }}</h1>

    <div v-for="p in printers" :key="p.id" class="panel">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap">
        <div>
          <strong>{{ p.name }}</strong>
          <span class="badge" :class="p.technology === 'fdm' ? '' : 'warn'" style="margin-left: 0.5rem">{{ p.technology === "fdm" ? t("tech.fdm") : t("tech.resineFull") }}</span>
          <div class="small muted">{{ p.volume_x }} × {{ p.volume_y }} × {{ p.volume_z }} mm · {{ t("printers.slicerLabel", { v: p.slicer ?? "—" }) }}</div>
        </div>
        <button class="danger small" @click="removePrinter(p.id)">{{ t("common.delete") }}</button>
      </div>

      <h2>{{ t("printers.presetsTitle") }}</h2>
      <table v-if="p.presets.length">
        <thead><tr><th>{{ t("printers.thName") }}</th><th>{{ t("printers.thSettings") }}</th><th></th></tr></thead>
        <tbody>
          <tr v-for="pr in p.presets" :key="pr.id">
            <td>{{ pr.name }}</td>
            <td class="muted small">{{ pr.settings_json }}</td>
            <td><button class="danger small" @click="removePreset(pr.id)">✕</button></td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted small">{{ t("printers.noPresets") }}</p>

      <div style="display: flex; gap: 0.5rem; margin-top: 0.5rem; flex-wrap: wrap">
        <input :ref="(el) => { presetForms[p.id] = presetForms[p.id] || { name: '', layerHeight: '', secPerLayer: '' } }" v-model="presetForms[p.id].name" :placeholder="t('printers.presetNamePlaceholder')" />
        <input v-model="presetForms[p.id].layerHeight" type="number" step="0.01" :placeholder="p.technology === 'fdm' ? t('printers.layerHeightFdm') : t('printers.layerHeightResin')" style="width: 150px" />
        <input v-if="p.technology === 'resine'" v-model="presetForms[p.id].secPerLayer" type="number" :placeholder="t('printers.secPerLayer')" style="width: 100px" />
        <button @click="addPreset(p.id)">{{ t("common.add") }}</button>
      </div>
    </div>

    <div class="panel">
      <button v-if="!showAdd" @click="showAdd = true">{{ t("printers.addPrinter") }}</button>
      <div v-else style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center">
        <select v-model="catalogChoice" @change="applyCatalog" style="border-color: var(--accent)">
          <option value="">{{ t("printers.catalogPlaceholder") }}</option>
          <option v-for="c in catalog" :key="c.name" :value="c.name">{{ c.name }} ({{ c.technology === "fdm" ? t("tech.fdm") : t("tech.resineShort") }})</option>
        </select>
        <input v-model="form.name" :placeholder="t('printers.namePlaceholder')" />
        <select v-model="form.technology">
          <option value="fdm">{{ t("tech.fdm") }}</option>
          <option value="resine">{{ t("tech.resineFull") }}</option>
        </select>
        <input v-model="form.volume_x" type="number" :placeholder="t('printers.volumeX')" style="width: 90px" />
        <input v-model="form.volume_y" type="number" :placeholder="t('printers.volumeY')" style="width: 90px" />
        <input v-model="form.volume_z" type="number" :placeholder="t('printers.volumeZ')" style="width: 90px" />
        <input v-model="form.slicer" :placeholder="t('printers.slicerPlaceholder')" />
        <button class="primary" @click="addPrinter">{{ t("common.add") }}</button>
        <button @click="showAdd = false">{{ t("common.cancel") }}</button>
      </div>
    </div>
  </main>
  <main v-else><p style="padding: 2rem">{{ t("common.loading") }}</p></main>
</template>