<script setup lang="ts">
// Installation guidée au premier lancement : bibliothèque, première imprimante,
// import Spoolman facultatif. Le compte administrateur est créé à la connexion.
const status = ref<{ library_configured: boolean; models_count: number; printers_count: number; last_scan: string | null } | null>(null)
const scanning = ref(false)
const scanMessage = ref("")

async function load() {
  status.value = await $fetch("/api/setup/status")
}
onMounted(load)

async function runScan() {
  scanning.value = true
  scanMessage.value = ""
  try {
    const res = await $fetch<{ models: number; files: number; durationMs: number }>("/api/scan", { method: "POST" })
    scanMessage.value = `Inventaire terminé : ${res.models} modèles, ${res.files} fichiers en ${(res.durationMs / 1000).toFixed(1)} s`
    await load()
  } catch (err: any) {
    scanMessage.value = `Échec : ${err.statusMessage ?? err.message}`
  } finally {
    scanning.value = false
  }
}

const libraryOk = computed(() => status.value?.library_configured && (status.value.models_count > 0 || status.value.last_scan))
const printerOk = computed(() => (status.value?.printers_count ?? 0) > 0)
const allDone = computed(() => libraryOk.value && printerOk.value)
</script>

<template>
  <main v-if="status" style="max-width: 640px">
    <h1>Démarrage</h1>

    <div class="panel">
      <h2 style="margin-top: 0">
        <span :class="libraryOk ? 'badge ok' : 'badge warn'">{{ libraryOk ? "✓" : "…" }}</span>
        Bibliothèque
      </h2>
      <p v-if="!status.library_configured" class="small">
        Aucun dossier de bibliothèque configuré. Renseignez <code>ATELIER_LIBRARY_PATH</code> dans le conteneur
        (docker-compose.yml ou modèle Unraid), puis redémarrez-le.
      </p>
      <template v-else>
        <p class="small muted">
          {{ status.models_count }} modèle(s) indexé(s)<template v-if="status.last_scan">, dernier scan : {{ status.last_scan }}</template>.
        </p>
        <button :disabled="scanning" @click="runScan">{{ scanning ? "Scan en cours…" : "Lancer un scan complet" }}</button>
        <span v-if="scanMessage" class="small" style="margin-left: 0.6rem">{{ scanMessage }}</span>
      </template>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">
        <span :class="printerOk ? 'badge ok' : 'badge warn'">{{ printerOk ? "✓" : "…" }}</span>
        Première imprimante
      </h2>
      <p v-if="!printerOk" class="small muted">
        Ajoutez votre première imprimante — choisissez son modèle dans le catalogue, volume et slicer sont préremplis.
      </p>
      <NuxtLink v-else to="/imprimantes" class="small">{{ status.printers_count }} imprimante(s) configurée(s) — voir les Imprimantes</NuxtLink>
      <div style="margin-top: 0.6rem">
        <NuxtLink to="/imprimantes"><button>Ajouter une imprimante</button></NuxtLink>
      </div>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0"><span class="badge">facultatif</span> Import Spoolman</h2>
      <p class="small muted">Si vous utilisez déjà Spoolman, importez bobines et produits en quelques clics (API ou fichier CSV/JSON).</p>
      <NuxtLink to="/reglages"><button>Ouvrir les Réglages</button></NuxtLink>
    </div>

    <div v-if="allDone" class="panel" style="border-color: var(--ok)">
      <strong>Tout est prêt.</strong>
      <NuxtLink to="/" style="margin-left: 0.6rem">Ouvrir la Bibliothèque →</NuxtLink>
    </div>
  </main>
  <main v-else><p style="padding: 2rem">Chargement…</p></main>
</template>