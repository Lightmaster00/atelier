<script setup lang="ts">
interface ModelRow {
  id: number; name: string; license: string | null; character_name: string | null
  creator: string; type: string | null; completeness: string; manual_status: string | null
  file_count: number; cover_url: string | null; render_url: string | null; mesh_count: number
}
type Facet = { value: string; count: number }
interface Facets { licenses: Facet[]; creators: Facet[]; types: Facet[]; completions: Facet[]; tags: Facet[]; nsfw: number }

const PAGE = 60
const NONE = "__none__"
const { t, tCompleteness, tType } = useI18n()
const route = useRoute()
const router = useRouter()

// Filters live in the address: the back button and shared links keep them.
const KEYS = ["q", "category", "license", "creator", "collection", "type", "completeness", "tag", "sort", "nsfw", "view"] as const
const filters = reactive(Object.fromEntries(KEYS.map((k) => [k, typeof route.query[k] === "string" ? route.query[k] : ""])) as Record<(typeof KEYS)[number], string>)

const models = ref<ModelRow[]>([])
const total = ref(0)
const facets = ref<Facets | null>(null)
const loading = ref(true)
const error = ref("")
let request = 0

function params(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of KEYS) if (filters[k] && k !== "view") out[k] = filters[k]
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
  for (const k of KEYS) if (!["sort", "nsfw", "category"].includes(k)) filters[k] = ""
}

let debounce: ReturnType<typeof setTimeout>
const asQuery = () => Object.fromEntries(KEYS.filter((k) => filters[k]).map((k) => [k, filters[k]]))
watch(filters, () => {
  clearTimeout(debounce)
  debounce = setTimeout(() => {
    if (KEYS.some((k) => (route.query[k] ?? "") !== filters[k])) router.replace({ query: asQuery() })
    refresh()
  }, 250)
})
// A folder opened, or the back button: the address decides.
watch(() => route.query, (q) => {
  if (route.path !== "/") return
  for (const k of KEYS) { const v = typeof q[k] === "string" ? (q[k] as string) : ""; if (filters[k] !== v) filters[k] = v }
})
onBeforeUnmount(() => clearTimeout(debounce))
const shortlist = useShortlist()
const showFilters = ref(false) // small screens only
const active = computed(() => KEYS.filter((k) => filters[k] && !["q", "sort", "nsfw", "view", "category"].includes(k)))
function label(k: (typeof KEYS)[number]) {
  const v = filters[k]
  if (v === NONE) return t(k === "license" ? "index.noLicense" : k === "creator" ? "browse.unknownCreator" : "index.noTag")
  if (k === "collection") return collections.value.find((c) => c.value === v)?.label ?? v
  return k === "type" ? tType(v) : k === "completeness" ? tCompleteness(v) : v
}

// Folders first; the list appears once something is chosen or searched.
const selecting = ref(false)
const browsing = computed(() => filters.view !== "all" && !selecting.value && !filters.q && !active.value.length)
const categories = ref<Array<{ value: string; count: number }>>([])
const categoryName = (c: string) => { const k = `category.${c}`, s = t(k); return s === k ? c.charAt(0).toUpperCase() + c.slice(1) : s }
const views = computed(() => [["", t("browse.byLicense")], ["creators", t("browse.byCreator")], ["all", t("browse.everything")]] as const)
function show(patch: Partial<Record<(typeof KEYS)[number], string>>) {
  clearFilters()
  Object.assign(filters, patch)
}

// Inside a license or a creator: its collections, when their names say something.
interface Folder { value: string; label: string | null; count: number }
const collections = ref<Folder[]>([])
const allCollections = ref(false)
let asked = 0
async function loadCollections() {
  const mine = ++asked
  allCollections.value = false
  if (browsing.value || !(filters.license || filters.creator)) { collections.value = []; return }
  const { collection: _, sort: __, ...rest } = params()
  const res = await $fetch<{ categories: Array<{ value: string; count: number }>; groups: Folder[] }>("/api/browse", { query: { ...rest, by: "collection" } }).catch(() => null)
  if (mine !== asked) return
  const named = (res?.groups ?? []).filter((g) => g.label).sort((a, b) => a.label!.localeCompare(b.label!, undefined, { numeric: true }))
  // A few stray folders are no way to sort hundreds of models.
  const sum = (list: Folder[]) => list.reduce((n, g) => n + g.count, 0)
  collections.value = named.length > 1 && sum(named) >= sum(res!.groups) * 0.3 ? named : []
}
const nobody = (c: string | null) => !c || c === "Inconnu"
const subtitle = (m: ModelRow) => [filters.license ? null : m.license, filters.creator || nobody(m.creator) ? null : m.creator].filter(Boolean).join(" · ")
const title = computed(() => (filters.q ? "" : label(filters.license && filters.license !== "Original" ? "license" : filters.creator ? "creator" : "license")))
const waiting = ref(0)
const loadCategories = async () => { categories.value = (await $fetch<{ categories: Array<{ value: string; count: number }> }>("/api/browse", { query: { by: "category", nsfw: filters.nsfw === "show" ? "show" : "hide" } }).catch(() => null))?.categories ?? [] }
const refresh = () => (browsing.value ? undefined : Promise.all([load(), loadCollections()]))
watch(() => filters.nsfw, loadCategories)
watch(browsing, (b) => { if (!b && !models.value.length) load() })
onMounted(async () => {
  await Promise.all([loadFacets(), loadCategories(), refresh(), shortlist.load()])
  waiting.value = (await $fetch<{ waiting: number }>("/api/identify").catch(() => null))?.waiting ?? 0
})

// Selection and bulk edit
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

/** Only what needs attention: “unverified” on 5,000 cards says nothing. */
function notice(m: ModelRow): { cls: string; label: string } | null {
  if (m.manual_status === "imprime_avec_succes") return { cls: "ok", label: t("status.printedSuccess") }
  if (m.manual_status === "verifie_complet") return { cls: "ok", label: t("status.verifiedComplete") }
  if (/^(probablement )?incomplet|^archive$/.test(m.completeness)) return { cls: "warn", label: tCompleteness(m.completeness) }
  if (m.completeness === "vide") return { cls: "bad", label: tCompleteness(m.completeness) }
  return null
}
</script>

<template>
  <main class="library" :class="{ browsing }">
    <aside v-if="!browsing" :class="{ open: showFilters }">
      <form @submit.prevent>
        <label>{{ t("filter.license") }}
          <select v-model="filters.license">
          <option value="">{{ t("filter.any") }}</option>
          <option :value="NONE">{{ t("index.noLicense") }}</option>
          <option v-for="f in facets?.licenses" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option>
          </select>
        </label>
        <label>{{ t("filter.creator") }}
          <select v-model="filters.creator">
          <option value="">{{ t("filter.any") }}</option>
          <option v-for="f in facets?.creators" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option>
          </select>
        </label>
        <label>{{ t("filter.type") }}
          <select v-model="filters.type">
          <option value="">{{ t("filter.any") }}</option>
          <option v-for="f in facets?.types" :key="f.value" :value="f.value">{{ tType(f.value) }} ({{ f.count }})</option>
          </select>
        </label>
        <label>{{ t("filter.tag") }}
          <select v-model="filters.tag">
          <option value="">{{ t("filter.any") }}</option>
          <option :value="NONE">{{ t("index.noTag") }}</option>
          <option v-for="f in facets?.tags" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option>
          </select>
        </label>
        <label>{{ t("filter.completeness") }}
          <select v-model="filters.completeness">
          <option value="">{{ t("filter.any") }}</option>
          <option v-for="f in facets?.completions" :key="f.value" :value="f.value">{{ tCompleteness(f.value) }} ({{ f.count }})</option>
          </select>
        </label>
        <label v-if="facets?.nsfw" class="check">
          <input type="checkbox" :checked="filters.nsfw === 'show'" @change="filters.nsfw = filters.nsfw === 'show' ? '' : 'show'" />
          {{ t("index.showNsfw", { n: facets.nsfw }) }}
        </label>
      </form>
    </aside>

    <section>
      <div class="search">
        <input v-model="filters.q" type="search" :aria-label="t('index.searchPlaceholder')" :placeholder="t('index.searchPlaceholder')" />
        <button v-if="!browsing" class="only-small" :aria-expanded="showFilters" @click="showFilters = !showFilters">{{ t("index.filters") }}<template v-if="active.length"> ({{ active.length }})</template></button>
      </div>
      <nav class="tabs" :aria-label="t('browse.categories')">
        <button :aria-pressed="!filters.category" @click="filters.category = ''">{{ t("browse.all") }}</button>
        <button v-for="c in categories" :key="c.value" :aria-pressed="filters.category === c.value" @click="filters.category = c.value">{{ categoryName(c.value) }} <span class="muted">{{ c.count.toLocaleString() }}</span></button>
      </nav>
      <div v-if="!filters.q && !active.length" class="toolbar">
        <span class="switch" role="group" :aria-label="t('browse.view')">
          <button v-for="[v, name] in views" :key="v" :aria-pressed="filters.view === v" @click="show({ view: v })">{{ name }}</button>
        </span>
        <label v-if="browsing && facets?.nsfw" class="right small muted check">
          <input type="checkbox" :checked="filters.nsfw === 'show'" @change="filters.nsfw = filters.nsfw === 'show' ? '' : 'show'" />
          {{ t("index.showNsfw", { n: facets.nsfw }) }}
        </label>
      </div>
      <p v-if="browsing && waiting" class="small muted waiting">{{ t("browse.waiting", { n: waiting.toLocaleString() }) }} · <NuxtLink to="/identifier">{{ t("browse.waitingLink") }}</NuxtLink></p>

      <LibraryFolders v-if="browsing" :by="filters.view === 'creators' ? 'creator' : 'license'" :category="filters.category" :nsfw="filters.nsfw === 'show'" />
      <template v-else>
      <header v-if="active.length && title" class="where">
        <button class="ghost small" @click="show({ view: filters.license && filters.license !== 'Original' ? '' : filters.view })">‹ {{ t("browse.library") }}</button>
        <h1>{{ title }}</h1>
      </header>
      <div v-if="collections.length" class="folders" role="group" :aria-label="t('browse.collections')">
        <button v-for="c in allCollections ? collections : collections.slice(0, 14)" :key="c.value" :aria-pressed="filters.collection === c.value" @click="filters.collection = filters.collection === c.value ? '' : c.value">{{ c.label }} <span class="muted">{{ c.count }}</span></button>
        <button v-if="collections.length > 14" class="ghost" @click="allCollections = !allCollections">{{ allCollections ? t("browse.showLess") : t("browse.showAll", { n: collections.length }) }}</button>
      </div>
      <div class="toolbar">
        <strong aria-live="polite">{{ loading && !models.length ? t("common.loading") : t("common.models", { n: total.toLocaleString() }) }}</strong>
        <button v-for="k in active" :key="k" class="chip" :aria-label="t('index.removeFilter', { name: label(k) })" @click="filters[k] = ''">{{ label(k) }} ×</button>
        <button v-if="active.length > 1 || (active.length && filters.q)" class="ghost small" @click="clearFilters">{{ t("index.reset") }}</button>
        <span class="right">
          <select v-model="filters.sort" :aria-label="t('index.sort')">
            <option value="">{{ t("index.sortName") }}</option>
            <option v-for="s in ['recent', 'license', 'creator', 'size']" :key="s" :value="s">{{ t(`index.sort.${s}`) }}</option>
          </select>
          <button @click="selecting ? stopSelecting() : (selecting = true)">{{ selecting ? t("common.cancel") : t("bulk.select") }}</button>
        </span>
      </div>
      <p v-if="error" class="panel bad">{{ error }}</p>
      <p v-if="message" class="panel" role="status">{{ message }}</p>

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

      <p v-if="!loading && !error && models.length === 0" class="panel muted">
        {{ active.length || filters.q ? t("index.noMatch") : t("index.empty") }}
      </p>

      <div class="grid-cards">
        <article v-for="m in models" :key="m.id" class="card" :class="{ picked: selected.has(m.id) }">
          <component
            :is="selecting ? 'button' : NuxtLinkComponent"
            v-bind="selecting ? { type: 'button', 'aria-pressed': selected.has(m.id) } : { to: `/models/${m.id}` }"
            class="open" @click="selecting && toggle(m.id)"
          >
            <ModelPicture :cover="m.cover_url" :drawing="m.render_url" />
            <span class="body">
              <strong>{{ m.name }}</strong>
              <span v-if="subtitle(m)" class="small muted">{{ subtitle(m) }}</span>
              <span v-if="notice(m)" class="badge" :class="notice(m)!.cls">{{ notice(m)!.label }}</span>
            </span>
          </component>
          <button v-if="!selecting && m.mesh_count" class="keep" :aria-pressed="shortlist.has(m.id)" :aria-label="t('choose.keep', { name: m.name })" :title="t('choose.keepShort')" @click="shortlist.toggle(m.id)">
            {{ shortlist.has(m.id) ? "♥" : "♡" }}
          </button>
        </article>
      </div>

      <p v-if="models.length < total" style="text-align: center">
        <button :disabled="loading" @click="load(true)">{{ loading ? "…" : t("index.more", { shown: models.length, total }) }}</button>
      </p>
      </template>
    </section>
  </main>
</template>

<script lang="ts">
import { NuxtLink as NuxtLinkComponent } from "#components"
</script>

<style scoped>
.library { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 1.6rem; align-items: start; }
.library.browsing { grid-template-columns: minmax(0, 1fr); }
.tabs { display: flex; gap: 1.3rem; margin-top: 0.8rem; border-bottom: 1px solid var(--border); overflow-x: auto; }
.tabs button { background: none; border: 0; border-bottom: 2px solid transparent; border-radius: 0; padding: 0.55rem 0; color: var(--muted); white-space: nowrap; }
.tabs button[aria-pressed="true"] { color: var(--text); font-weight: 600; border-bottom-color: var(--accent); }
.tabs .muted { font-size: 0.8rem; font-weight: 400; }
.switch { display: inline-flex; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; background: var(--panel); }
.switch button { border: 0; border-radius: 0; background: none; color: var(--muted); }
.switch button[aria-pressed="true"] { background: var(--panel-2); color: var(--text); font-weight: 600; }
.waiting { margin: 0 0 0.8rem; }
.where { margin-top: 0.9rem; }
.where h1 { margin: 0.1rem 0 0; }
.where button { padding-left: 0; }
.where button:hover { background: none; }
.folders { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.8rem; }
.folders button { padding: 0.25rem 0.65rem; font-size: 0.88rem; }
.folders button[aria-pressed="true"] { border-color: var(--accent); background: var(--accent-soft); }
.toolbar .check { display: flex; gap: 0.4rem; align-items: center; }
aside form { display: grid; gap: 0.8rem; }
aside { position: sticky; top: 4.7rem; }
aside label { display: grid; gap: 0.25rem; font-size: 0.85rem; color: var(--muted); }
aside select { width: 100%; }
aside .check { display: flex; gap: 0.5rem; align-items: center; }
.search { display: flex; gap: 0.5rem; }
.search input { flex: 1; min-width: 0; padding: 0.65rem 0.9rem; }
.only-small { display: none; }
.toolbar { display: flex; gap: 0.5rem; align-items: center; margin: 0.9rem 0; flex-wrap: wrap; }
.right { margin-left: auto; display: flex; gap: 0.5rem; }
.chip { background: var(--accent-soft); border-color: transparent; padding: 0.2rem 0.6rem; font-size: 0.85rem; }
.filters { display: flex; gap: 0.5rem; margin-top: 0.6rem; flex-wrap: wrap; }
.filters input { flex: 1; min-width: 150px; }
.bulk { position: sticky; top: 4rem; z-index: 5; }
.card { position: relative; background: var(--panel); border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
.card:hover { border-color: var(--muted); }
.card.picked { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent); }
.open { display: flex; flex-direction: column; width: 100%; height: 100%; padding: 0; border: 0; border-radius: 0; background: none; text-align: left; color: inherit; text-decoration: none; }
.body { display: flex; flex-direction: column; align-items: flex-start; gap: 0.2rem; padding: 0.65rem 0.75rem 0.75rem; overflow-wrap: anywhere; }
.body strong { line-height: 1.3; font-weight: 600; }
.keep { position: absolute; top: 0.45rem; right: 0.45rem; width: 2.2rem; height: 2.2rem; padding: 0; line-height: 1; font-size: 1.1rem; background: var(--panel); color: var(--muted); }
.keep[aria-pressed="true"] { color: var(--accent); }
@media (max-width: 820px) {
  .library, .library.browsing { grid-template-columns: minmax(0, 1fr); gap: 0; }
  aside { position: static; display: none; margin-bottom: 0.8rem; }
  aside.open { display: block; }
  .only-small { display: block; }
  .right { margin-left: 0; width: 100%; }
}
</style>
