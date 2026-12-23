<script setup lang="ts">
interface ModelRow {
  id: number; name: string; license: string | null; character_name: string | null
  creator: string; type: string | null; completeness: string; manual_status: string | null
  file_count: number; cover_url: string | null
}
type Facet = { value: string; count: number }
interface Facets { licenses: Facet[]; creators: Facet[]; types: Facet[]; completions: Facet[]; tags: Facet[]; nsfw: number }

const PAGE = 60
const NONE = "__none__"
const { t, tCompleteness, tType } = useI18n()
const route = useRoute()
const router = useRouter()

// Filters live in the address: the back button and shared links keep them.
const KEYS = ["q", "license", "creator", "type", "completeness", "tag", "sort", "nsfw"] as const
const filters = reactive(Object.fromEntries(KEYS.map((k) => [k, typeof route.query[k] === "string" ? route.query[k] : ""])) as Record<(typeof KEYS)[number], string>)

const models = ref<ModelRow[]>([])
const total = ref(0)
const facets = ref<Facets | null>(null)
const loading = ref(true)
const error = ref("")
let request = 0

function params(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of KEYS) if (filters[k]) out[k] = filters[k]
  if (filters.nsfw !== "show") out.nsfw = "hide"
  return out
}

async function load(more = false) {
  const mine = ++request
  loading.value = true
  error.value = ""
  if (!more) selected.value = new Set()
  try {
    const res = await $fetch.raw<ModelRow[]>("/api/models", { params: { ...params(), limit: PAGE, offset: more ? models.value.length : 0 } })
    if (mine !== request) return // a newer search answered first
    const rows = res._data ?? []
    models.value = more ? [...models.value, ...rows] : rows
    total.value = Number(res.headers.get("x-total-count") ?? models.value.length)
  } catch (err: any) {
    if (mine === request) error.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    if (mine === request) loading.value = false
  }
}
const loadFacets = async () => { facets.value = await $fetch<Facets>("/api/facets").catch(() => null) }

function clearFilters() {
  for (const k of KEYS) if (k !== "sort" && k !== "nsfw") filters[k] = ""
}

let debounce: ReturnType<typeof setTimeout>
watch(filters, () => {
  clearTimeout(debounce)
  debounce = setTimeout(() => {
    router.replace({ query: Object.fromEntries(KEYS.filter((k) => filters[k]).map((k) => [k, filters[k]])) })
    load()
  }, 250)
})
onBeforeUnmount(() => clearTimeout(debounce))
onMounted(() => Promise.all([loadFacets(), load()]))

// Selection and bulk edit
const selecting = ref(false)
const selected = ref<Set<number>>(new Set())
const bulk = reactive({ license: "", creator: "", type: "", addTags: "", removeTags: "" })
const saving = ref(false)
const message = ref("")

function toggle(id: number) {
  const s = new Set(selected.value)
  if (!s.delete(id)) s.add(id)
  selected.value = s
}
async function selectAll() {
  selected.value = new Set(await $fetch<number[]>("/api/models/ids", { params: params() }))
}
function stopSelecting() {
  selecting.value = false
  selected.value = new Set()
}
const tagList = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean)
const bulkEmpty = computed(() => !Object.values(bulk).some((v) => v.trim()))

async function applyBulk() {
  const n = selected.value.size
  if (!n || bulkEmpty.value || !confirm(t("bulk.confirm", { n }))) return
  saving.value = true
  message.value = ""
  try {
    const res = await $fetch<{ updated: number; failed: unknown[] }>("/api/models/bulk", {
      method: "POST",
      body: { ids: [...selected.value], patch: { license: bulk.license, creator: bulk.creator, type: bulk.type, addTags: tagList(bulk.addTags), removeTags: tagList(bulk.removeTags) } },
    })
    message.value = t(res.failed.length ? "bulk.partial" : "bulk.done", { n: res.updated, failed: res.failed.length })
    Object.assign(bulk, { license: "", creator: "", type: "", addTags: "", removeTags: "" })
    await Promise.all([loadFacets(), load()])
  } catch (err: any) {
    message.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    saving.value = false
  }
}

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
      <input v-model="filters.q" type="search" :aria-label="t('index.searchPlaceholder')" :placeholder="t('index.searchPlaceholder')" style="width: 100%" />
      <div class="filters">
        <select v-model="filters.license" :aria-label="t('index.allLicenses')">
          <option value="">{{ t("index.allLicenses") }}</option>
          <option :value="NONE">{{ t("index.noLicense") }}</option>
          <option v-for="f in facets?.licenses" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option>
        </select>
        <select v-model="filters.creator" :aria-label="t('index.allCreators')">
          <option value="">{{ t("index.allCreators") }}</option>
          <option v-for="f in facets?.creators" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option>
        </select>
        <select v-model="filters.type" :aria-label="t('index.allTypes')">
          <option value="">{{ t("index.allTypes") }}</option>
          <option v-for="f in facets?.types" :key="f.value" :value="f.value">{{ tType(f.value) }} ({{ f.count }})</option>
        </select>
        <select v-model="filters.completeness" :aria-label="t('index.allCompleteness')">
          <option value="">{{ t("index.allCompleteness") }}</option>
          <option v-for="f in facets?.completions" :key="f.value" :value="f.value">{{ tCompleteness(f.value) }} ({{ f.count }})</option>
        </select>
        <select v-model="filters.tag" :aria-label="t('index.allTags')">
          <option value="">{{ t("index.allTags") }}</option>
          <option :value="NONE">{{ t("index.noTag") }}</option>
          <option v-for="f in facets?.tags" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option>
        </select>
        <select v-model="filters.sort" :aria-label="t('index.sort')">
          <option value="">{{ t("index.sortName") }}</option>
          <option v-for="s in ['recent', 'license', 'creator', 'size']" :key="s" :value="s">{{ t(`index.sort.${s}`) }}</option>
        </select>
        <label v-if="facets?.nsfw" class="small muted check">
          <input type="checkbox" :checked="filters.nsfw === 'show'" @change="filters.nsfw = filters.nsfw === 'show' ? '' : 'show'" />
          {{ t("index.showNsfw", { n: facets.nsfw }) }}
        </label>
        <button @click="clearFilters">{{ t("index.reset") }}</button>
      </div>
    </div>

    <div class="toolbar">
      <span class="muted small" aria-live="polite">{{ loading && !models.length ? t("common.loading") : t("common.models", { n: total }) }}</span>
      <button class="small" @click="selecting ? stopSelecting() : (selecting = true)">{{ selecting ? t("common.cancel") : t("bulk.select") }}</button>
    </div>
    <p v-if="error" class="panel small badge bad">{{ error }}</p>
    <p v-if="message" class="panel small" role="status">{{ message }}</p>

    <form v-if="selecting" class="panel bulk" @submit.prevent="applyBulk">
      <div class="toolbar" style="margin: 0">
        <strong>{{ t("bulk.selected", { n: selected.size }) }}</strong>
        <button type="button" class="small" @click="selectAll">{{ t("bulk.selectAll", { n: total }) }}</button>
        <button type="button" class="small" :disabled="!selected.size" @click="selected = new Set()">{{ t("bulk.selectNone") }}</button>
      </div>
      <div class="filters">
        <input v-model="bulk.license" list="known-licenses" :placeholder="t('model.placeholderLicense')" :aria-label="t('model.placeholderLicense')" />
        <input v-model="bulk.creator" list="known-creators" :placeholder="t('model.placeholderCreator')" :aria-label="t('model.placeholderCreator')" />
        <input v-model="bulk.type" list="known-types" :placeholder="t('model.placeholderType')" :aria-label="t('model.placeholderType')" />
        <input v-model="bulk.addTags" :placeholder="t('bulk.addTags')" :aria-label="t('bulk.addTags')" />
        <input v-model="bulk.removeTags" :placeholder="t('bulk.removeTags')" :aria-label="t('bulk.removeTags')" />
        <button class="primary" :disabled="saving || !selected.size || bulkEmpty">{{ saving ? "…" : t("bulk.apply") }}</button>
      </div>
      <p class="small muted" style="margin: 0.5rem 0 0">{{ t("bulk.hint") }}</p>
      <datalist id="known-licenses"><option v-for="f in facets?.licenses" :key="f.value" :value="f.value" /></datalist>
      <datalist id="known-creators"><option v-for="f in facets?.creators" :key="f.value" :value="f.value" /></datalist>
      <datalist id="known-types"><option v-for="f in facets?.types" :key="f.value" :value="f.value" /></datalist>
    </form>

    <div v-if="!loading && !error && models.length === 0" class="panel muted">
      {{ Object.keys(params()).some((k) => k !== "nsfw" && k !== "sort") ? t("index.noMatch") : t("index.empty") }}
    </div>

    <div class="grid-cards">
      <component
        :is="selecting ? 'button' : NuxtLinkComponent" v-for="m in models" :key="m.id"
        v-bind="selecting ? { type: 'button', 'aria-pressed': selected.has(m.id) } : { to: `/models/${m.id}` }"
        class="panel card" :class="{ picked: selected.has(m.id) }" @click="selecting && toggle(m.id)"
      >
        <span class="thumb">
          <img v-if="m.cover_url" :src="m.cover_url" alt="" loading="lazy" />
          <span v-else class="thumb-placeholder">3D</span>
        </span>
        <span class="body">
          <strong>{{ m.name }}</strong>
          <span class="small muted">{{ m.creator }} · {{ t("common.files", { n: m.file_count }) }}</span>
          <span class="badges">
            <span v-if="m.license" class="badge">{{ m.license }}</span>
            <span v-if="m.type" class="badge">{{ tType(m.type) }}</span>
            <span class="badge" :class="statusBadge(m).cls">{{ statusBadge(m).label }}</span>
          </span>
        </span>
      </component>
    </div>

    <p v-if="models.length < total" style="text-align: center">
      <button :disabled="loading" @click="load(true)">{{ loading ? "…" : t("index.more", { shown: models.length, total }) }}</button>
    </p>
  </main>
</template>

<script lang="ts">
import { NuxtLink as NuxtLinkComponent } from "#components"
</script>

<style scoped>
.filters { display: flex; gap: 0.5rem; margin-top: 0.6rem; flex-wrap: wrap; }
.filters select { max-width: 220px; }
.filters input { flex: 1; min-width: 150px; }
.check { display: flex; align-items: center; gap: 0.35rem; }
.check input { min-width: 0; flex: none; }
.toolbar { display: flex; gap: 0.6rem; align-items: center; margin: 0.8rem 0; flex-wrap: wrap; }
.bulk { position: sticky; top: 3.6rem; z-index: 5; }
.card { display: flex; flex-direction: column; padding: 0; margin: 0; overflow: hidden; text-align: left; color: inherit; transition: border-color 0.15s; }
.card:hover, .card:focus-visible { border-color: var(--accent); }
.card.picked { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent); }
.thumb { height: 150px; background: var(--panel-2); display: flex; align-items: center; justify-content: center; overflow: hidden; }
.thumb img { width: 100%; height: 100%; object-fit: cover; }
.thumb-placeholder { color: var(--muted); font-size: 2rem; font-weight: 700; opacity: 0.3; }
.body { display: flex; flex-direction: column; gap: 0.25rem; padding: 0.6rem; overflow-wrap: anywhere; }
.badges { margin-top: 0.2rem; display: flex; gap: 0.35rem; flex-wrap: wrap; }
</style>
