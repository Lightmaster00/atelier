<script setup lang="ts">
interface ModelRow {
  id: number; name: string; license: string | null; character_name: string | null
  creator: string; type: string | null; completeness: string; manual_status: string | null
  file_count: number; cover_url: string | null
}
interface Facets { licenses: Array<{ value: string; count: number }>; creators: Array<{ value: string; count: number }>; types: Array<{ value: string; count: number }>; completions: Array<{ value: string; count: number }> }

const { t, tCompleteness, tType } = useI18n()

const q = ref("")
const license = ref("")
const creator = ref("")
const type = ref("")
const completeness = ref("")
const models = ref<ModelRow[]>([])
const facets = ref<Facets | null>(null)
const loading = ref(true)

async function load() {
  loading.value = true
  const params: Record<string, string> = { limit: "100" }
  if (q.value) params.q = q.value
  if (license.value) params.license = license.value
  if (creator.value) params.creator = creator.value
  if (type.value) params.type = type.value
  if (completeness.value) params.completeness = completeness.value
  try {
    models.value = await $fetch("/api/models", { params })
  } finally {
    loading.value = false
  }
}

function clearFilters() {
  q.value = ""; license.value = ""; creator.value = ""; type.value = ""; completeness.value = ""
  load()
}

watch([license, creator, type, completeness], load)
let debounce: ReturnType<typeof setTimeout>
watch(q, () => { clearTimeout(debounce); debounce = setTimeout(load, 300) })

onMounted(async () => {
  facets.value = await $fetch("/api/facets").catch(() => null)
  await load()
})

function statusBadge(m: ModelRow): { cls: string; label: string } {
  if (m.manual_status === "verifie_complet") return { cls: "ok", label: t("status.verifiedComplete") }
  if (m.manual_status === "imprime_avec_succes") return { cls: "ok", label: t("status.printedSuccess") }
  if (m.completeness === "complet") return { cls: "ok", label: tCompleteness(m.completeness) }
  if (m.completeness.startsWith("incomplet")) return { cls: "warn", label: tCompleteness(m.completeness) }
  if (m.completeness === "probablement incomplet") return { cls: "warn", label: tCompleteness(m.completeness) }
  if (m.completeness === "archive") return { cls: "warn", label: tCompleteness(m.completeness) }
  if (m.completeness === "vide") return { cls: "bad", label: tCompleteness(m.completeness) }
  return { cls: "", label: tCompleteness(m.completeness) }
}
</script>

<template>
  <main>
    <h1>{{ t("nav.library") }}</h1>

    <div class="panel">
      <input v-model="q" :placeholder="t('index.searchPlaceholder')" style="width: 100%" />
      <div style="display: flex; gap: 0.5rem; margin-top: 0.6rem; flex-wrap: wrap">
        <select v-model="license">
          <option value="">{{ t("index.allLicenses") }}</option>
          <option v-for="f in facets?.licenses" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option>
        </select>
        <select v-model="creator">
          <option value="">{{ t("index.allCreators") }}</option>
          <option v-for="f in facets?.creators" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option>
        </select>
        <select v-model="type">
          <option value="">{{ t("index.allTypes") }}</option>
          <option v-for="f in facets?.types" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option>
        </select>
        <select v-model="completeness">
          <option value="">{{ t("index.allCompleteness") }}</option>
          <option v-for="f in facets?.completions" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option>
        </select>
        <button @click="clearFilters">{{ t("index.reset") }}</button>
      </div>
    </div>

    <p class="muted small">{{ loading ? t("common.loading") : t("common.models", { n: models.length }) }}</p>

    <div v-if="!loading && models.length === 0" class="panel muted">
      {{ t("index.empty") }}
    </div>

    <div class="grid-cards">
      <NuxtLink v-for="m in models" :key="m.id" :to="`/models/${m.id}`" class="panel card" style="margin: 0; text-decoration: none; color: inherit">
        <div class="thumb">
          <img v-if="m.cover_url" :src="m.cover_url" :alt="m.name" loading="lazy" />
          <span v-else class="thumb-placeholder">3D</span>
        </div>
        <div style="padding: 0.6rem">
          <strong>{{ m.name }}</strong>
          <div class="small muted">{{ m.creator }} · {{ t("common.files", { n: m.file_count }) }}</div>
          <div style="margin-top: 0.4rem; display: flex; gap: 0.35rem; flex-wrap: wrap">
            <span v-if="m.license" class="badge">{{ m.license }}</span>
            <span v-if="m.type" class="badge">{{ tType(m.type) }}</span>
            <span class="badge" :class="statusBadge(m).cls">{{ statusBadge(m).label }}</span>
          </div>
        </div>
      </NuxtLink>
    </div>
  </main>
</template>

<style scoped>
.card { padding: 0; overflow: hidden; transition: border-color 0.15s; }
.card:hover { border-color: var(--accent); }
.thumb { height: 150px; background: var(--panel-2); display: flex; align-items: center; justify-content: center; overflow: hidden; }
.thumb img { width: 100%; height: 100%; object-fit: cover; }
.thumb-placeholder { color: var(--muted); font-size: 2rem; font-weight: 700; opacity: 0.3; }
</style>