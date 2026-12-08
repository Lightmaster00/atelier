<script setup lang="ts">
// Installation guidée au premier lancement : bibliothèque, première imprimante,
// import Spoolman facultatif. Le compte administrateur est créé à la connexion.
const { t } = useI18n()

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
    scanMessage.value = t("common.scanDone", { models: res.models, files: res.files, seconds: (res.durationMs / 1000).toFixed(1) })
    await load()
  } catch (err: any) {
    scanMessage.value = t("common.failed", { msg: err.statusMessage ?? err.message })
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
    <h1>{{ t("setup.title") }}</h1>

    <div class="panel">
      <h2 style="margin-top: 0">
        <span :class="libraryOk ? 'badge ok' : 'badge warn'">{{ libraryOk ? "✓" : "…" }}</span>
        {{ t("setup.libraryTitle") }}
      </h2>
      <p v-if="!status.library_configured" class="small">
        {{ t("setup.noLibraryHintBefore") }} <code>ATELIER_LIBRARY_PATH</code> {{ t("setup.noLibraryHintAfter") }}
      </p>
      <template v-else>
        <p class="small muted">
          {{ t("setup.indexed", { n: status.models_count }) }}<template v-if="status.last_scan">{{ t("setup.lastScan", { date: status.last_scan }) }}</template>.
        </p>
        <button :disabled="scanning" @click="runScan">{{ scanning ? t("settings.scanning") : t("settings.scanBtn") }}</button>
        <span v-if="scanMessage" class="small" style="margin-left: 0.6rem">{{ scanMessage }}</span>
      </template>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">
        <span :class="printerOk ? 'badge ok' : 'badge warn'">{{ printerOk ? "✓" : "…" }}</span>
        {{ t("setup.printerTitle") }}
      </h2>
      <p v-if="!printerOk" class="small muted">
        {{ t("setup.printerHint") }}
      </p>
      <NuxtLink v-else to="/imprimantes" class="small">{{ t("setup.printersConfigured", { n: status.printers_count }) }}</NuxtLink>
      <div style="margin-top: 0.6rem">
        <NuxtLink to="/imprimantes"><button>{{ t("setup.addPrinterBtn") }}</button></NuxtLink>
      </div>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0"><span class="badge">{{ t("setup.optionalBadge") }}</span> {{ t("settings.spoolmanTitle") }}</h2>
      <p class="small muted">{{ t("setup.spoolmanHint") }}</p>
      <NuxtLink to="/reglages"><button>{{ t("setup.openSettingsBtn") }}</button></NuxtLink>
    </div>

    <div v-if="allDone" class="panel" style="border-color: var(--ok)">
      <strong>{{ t("setup.allReady") }}</strong>
      <NuxtLink to="/" style="margin-left: 0.6rem">{{ t("setup.openLibrary") }}</NuxtLink>
    </div>
  </main>
  <main v-else><p style="padding: 2rem">{{ t("common.loading") }}</p></main>
</template>