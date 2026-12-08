<script setup lang="ts">
interface Preset { id: number; name: string; settings_json: string }
interface PrinterRow { id: number; name: string; technology: string; volume_x: number; volume_y: number; volume_z: number; slicer: string | null; presets: Preset[] }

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
  if (!confirm("Supprimer cette imprimante et ses préréglages ?")) return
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
    <h1>Imprimantes</h1>

    <div v-for="p in printers" :key="p.id" class="panel">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap">
        <div>
          <strong>{{ p.name }}</strong>
          <span class="badge" :class="p.technology === 'fdm' ? '' : 'warn'" style="margin-left: 0.5rem">{{ p.technology === "fdm" ? "FDM" : "résine MSLA" }}</span>
          <div class="small muted">{{ p.volume_x }} × {{ p.volume_y }} × {{ p.volume_z }} mm · slicer : {{ p.slicer ?? "—" }}</div>
        </div>
        <button class="danger small" @click="removePrinter(p.id)">Supprimer</button>
      </div>

      <h2>Préréglages</h2>
      <table v-if="p.presets.length">
        <thead><tr><th>Nom</th><th>Réglages</th><th></th></tr></thead>
        <tbody>
          <tr v-for="pr in p.presets" :key="pr.id">
            <td>{{ pr.name }}</td>
            <td class="muted small">{{ pr.settings_json }}</td>
            <td><button class="danger small" @click="removePreset(pr.id)">✕</button></td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted small">Aucun préréglage.</p>

      <div style="display: flex; gap: 0.5rem; margin-top: 0.5rem; flex-wrap: wrap">
        <input :ref="(el) => { presetForms[p.id] = presetForms[p.id] || { name: '', layerHeight: '', secPerLayer: '' } }" v-model="presetForms[p.id].name" placeholder="Nom du préréglage" />
        <input v-model="presetForms[p.id].layerHeight" type="number" step="0.01" :placeholder="p.technology === 'fdm' ? 'Couche (mm)' : 'Couche résine (mm)'" style="width: 150px" />
        <input v-if="p.technology === 'resine'" v-model="presetForms[p.id].secPerLayer" type="number" placeholder="s/couche" style="width: 100px" />
        <button @click="addPreset(p.id)">Ajouter</button>
      </div>
    </div>

    <div class="panel">
      <button v-if="!showAdd" @click="showAdd = true">+ Imprimante</button>
      <div v-else style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center">
        <select v-model="catalogChoice" @change="applyCatalog" style="border-color: var(--accent)">
          <option value="">Catalogue : choisir un modèle…</option>
          <option v-for="c in catalog" :key="c.name" :value="c.name">{{ c.name }} ({{ c.technology === "fdm" ? "FDM" : "résine" }})</option>
        </select>
        <input v-model="form.name" placeholder="Nom (ex. Elegoo Saturn 4 Ultra)" />
        <select v-model="form.technology">
          <option value="fdm">FDM</option>
          <option value="resine">Résine MSLA</option>
        </select>
        <input v-model="form.volume_x" type="number" placeholder="X (mm)" style="width: 90px" />
        <input v-model="form.volume_y" type="number" placeholder="Y (mm)" style="width: 90px" />
        <input v-model="form.volume_z" type="number" placeholder="Z (mm)" style="width: 90px" />
        <input v-model="form.slicer" placeholder="Slicer (OrcaSlicer, Lychee…)" />
        <button class="primary" @click="addPrinter">Ajouter</button>
        <button @click="showAdd = false">Annuler</button>
      </div>
    </div>
  </main>
  <main v-else><p style="padding: 2rem">Chargement…</p></main>
</template>