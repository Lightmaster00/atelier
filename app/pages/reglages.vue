<script setup lang="ts">
const settings = ref<Record<string, string>>({})
const scanning = ref(false)
const scanMessage = ref("")
const spoolmanUrl = ref("")
const spoolmanMessage = ref("")

async function load() {
  settings.value = await $fetch("/api/settings")
}
onMounted(load)

async function saveSettings() {
  await $fetch("/api/settings", { method: "PUT", body: { ...settings.value } })
  scanMessage.value = ""
  alert("Réglages enregistrés")
}

async function runScan() {
  scanning.value = true
  scanMessage.value = ""
  try {
    const res = await $fetch("/api/scan", { method: "POST" })
    scanMessage.value = `Inventaire terminé : ${res.models} modèles, ${res.files} fichiers en ${(res.durationMs / 1000).toFixed(1)} s`
  } catch (err: any) {
    scanMessage.value = `Échec : ${err.statusMessage ?? err.message}`
  } finally {
    scanning.value = false
  }
}

async function importSpoolman() {
  if (!spoolmanUrl.value) return
  spoolmanMessage.value = "Import en cours…"
  try {
    const res = await $fetch("/api/spoolman/import", { method: "POST", body: { url: spoolmanUrl.value } })
    spoolmanMessage.value = `${res.filaments} filaments (${res.productsCreated} produits créés), ${res.spoolsImported} bobines importées, ${res.spoolsUpdated} mises à jour`
  } catch (err: any) {
    spoolmanMessage.value = `Échec : ${err.statusMessage ?? err.message}`
  }
}
</script>

<template>
  <main v-if="settings">
    <h1>Réglages</h1>

    <div class="panel">
      <h2 style="margin-top: 0">Général</h2>
      <div style="display: flex; gap: 1rem; flex-wrap: wrap">
        <label>Prix du kWh (€)<br /><input v-model="settings.kwh_price" type="number" step="0.01" style="width: 120px" /></label>
        <label>Marge supports résine<br /><input v-model="settings.resin_margin" type="number" step="0.05" style="width: 120px" /></label>
        <label>Jours avant « à sécher »<br /><input v-model="settings.dry_days" type="number" style="width: 120px" /></label>
      </div>
      <button class="primary" style="margin-top: 0.8rem" @click="saveSettings">Enregistrer</button>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">Bibliothèque</h2>
      <p class="small muted">Le robot fait un passage complet au démarrage et chaque nuit. Bouton pour forcer un scan maintenant.</p>
      <button :disabled="scanning" @click="runScan">{{ scanning ? "Scan en cours…" : "Lancer un scan complet" }}</button>
      <span v-if="scanMessage" class="small" style="margin-left: 0.8rem">{{ scanMessage }}</span>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">Import Spoolman</h2>
      <p class="small muted">Collez l'adresse de votre instance Spoolman ; fabricants, produits et bobines sont importés. Réimport sans doublon possible (identifiants conservés).</p>
      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap">
        <input v-model="spoolmanUrl" placeholder="http://nas:8000" style="flex: 1; min-width: 220px" />
        <button @click="importSpoolman">Importer</button>
      </div>
      <span v-if="spoolmanMessage" class="small">{{ spoolmanMessage }}</span>
    </div>

    <div class="panel muted small">
      Chemins et surveillance du dossier d'arrivée se règlent dans l'environnement du conteneur
      (<code>ATELIER_LIBRARY_PATH</code>, <code>ATELIER_ARRIVEE_PATH</code>, <code>ATELIER_APPDATA</code>) — voir docker-compose.yml.
    </div>
  </main>
  <main v-else><p style="padding: 2rem">Chargement…</p></main>
</template>