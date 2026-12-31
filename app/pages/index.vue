<script setup lang="ts">
interface ModelRow {
  id: number; name: string; license: string | null; character_name: string | null
  creator: string; type: string | null; completeness: string; manual_status: string | null; collection: string | null; total_size: number; category: string | null; added_at: string | null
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
const KEYS = ["q", "category", "license", "creator", "collection", "type", "completeness", "tag", "universe", "state", "sort", "nsfw", "view"] as const
const filters = reactive(Object.fromEntries(KEYS.map((k) => [k, typeof route.query[k] === "string" ? route.query[k] : ""])) as Record<(typeof KEYS)[number], string>)

const models = ref<ModelRow[]>([])
const total = ref(0)
const facets = ref<Facets | null>(null)
const loading = ref(true)
const error = ref("")
let request = 0

function params(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of KEYS) if (filters[k] && k !== "view" && !(k === "sort" && filters[k] === "name")) out[k] = filters[k]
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
  for (const k of KEYS) if (!["sort", "nsfw", "category", "universe", "state"].includes(k)) filters[k] = ""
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
const showFilters = ref(false)
const active = computed(() => KEYS.filter((k) => filters[k] && !["q", "sort", "nsfw", "view", "category", "universe", "state"].includes(k)))
function label(k: (typeof KEYS)[number]) {
  const v = filters[k]
  if (v === NONE) return t(k === "license" ? "index.noLicense" : k === "creator" ? "browse.unknownCreator" : "index.noTag")
  if (k === "collection") return collections.value.find((c) => c.value === v)?.label ?? v
  return k === "type" ? tType(v) : k === "completeness" ? tCompleteness(v) : v
}

// Folders first; the list appears once something is chosen or searched.
const selecting = ref(false)
const bare = computed(() => !selecting.value && !filters.q && !active.value.length)
/** The entrance, the walls of universes and creators, else the models. */
const home = computed(() => bare.value && !filters.view && !filters.category && !filters.universe && !filters.state && !filters.sort)
const browsing = computed(() => home.value || (bare.value && (filters.view === "licenses" || filters.view === "creators")))
const { nobody, categoryName } = useLibraryNames()
const { counts, refresh: refreshCounts } = useOverview()
const views = computed(() => [["all", t("browse.models")], ["licenses", t("browse.licenses")], ["creators", t("browse.creators")]] as const)
const FAMILIES = ["comics", "games", "anime", "screen", "tabletop", "myths", "original", "other"]
const wall = computed(() => (filters.view === "licenses" || filters.view === "creators" ? filters.view : "all"))
const rooms = computed(() => [{ value: "", name: t("browse.everything2") }, ...(counts.value?.categories ?? []).filter((c) => c.value).map((c) => ({ value: c.value, name: categoryName(c.value) }))])
const roomLink = (value: string) => ({ path: "/", query: { view: filters.view || "all", ...(value ? { category: value } : {}), ...(filters.state ? { state: filters.state } : {}), ...(filters.nsfw ? { nsfw: filters.nsfw } : {}) } })
/** Where we are: the license, else the creator, else the whole library. */
const place = computed<"license" | "creator" | "collection" | null>(() => (filters.license && filters.license !== "Original" ? "license" : filters.creator ? "creator" : filters.license ? "license" : null))
const extra = computed(() => active.value.filter((k) => k !== place.value))
const hiddenFilters = computed(() => active.value.filter((k) => k === "tag" || k === "completeness" || k === "type").length)
function leavePlace() { for (const k of extra.value) filters[k] = "" }
function show(patch: Partial<Record<(typeof KEYS)[number], string>>) {
  clearFilters()
  Object.assign(filters, patch)
}

// Inside a license: its creators. Inside a creator: its licenses and collections, when their names say something.
interface Folder { value: string; label: string | null; count: number }
const collections = ref<Folder[]>([])
const neighbours = ref<Folder[]>([])
const neighbourKey = computed(() => (filters.license && filters.license !== "Original" ? "creator" : "license"))
let asked = 0
async function loadCollections() {
  const mine = ++asked
  if (browsing.value || !(filters.license || filters.creator)) { collections.value = neighbours.value = []; return }
  const groups = (by: string, without: string[]) => {
    const query = Object.fromEntries(Object.entries(params()).filter(([k]) => !["sort", ...without].includes(k)))
    return $fetch<{ groups: Folder[] }>("/api/browse", { query: { ...query, by } }).then((r) => r.groups).catch(() => [])
  }
  const [inside, around] = await Promise.all([groups("collection", ["collection"]), groups(neighbourKey.value, [neighbourKey.value, "collection"])])
  if (mine !== asked) return
  const named = inside.filter((g) => g.label).sort((a, b) => a.label!.localeCompare(b.label!, undefined, { numeric: true }))
  // A few stray folders are no way to sort hundreds of models.
  const sum = (list: Folder[]) => list.reduce((n, g) => n + g.count, 0)
  collections.value = named.length > 1 && sum(named) >= sum(inside) * 0.3 ? named : []
  neighbours.value = filters.license === "Original" || around.length < 2 ? [] : around.map((g) => ({ ...g, label: g.value && !nobody(g.value) ? g.value : t(neighbourKey.value === "creator" ? "browse.unknownCreator" : "browse.noLicense") }))
}
const subtitle = (m: ModelRow) => [filters.license || m.license === "Original" ? null : m.license, filters.creator || nobody(m.creator) ? null : m.creator].filter(Boolean).join(", ")
const title = computed(() => (!place.value ? (filters.category ? categoryName(filters.category) : t("browse.library")) : filters[place.value] === "Original" ? t("universe.original") : label(place.value)))
const everything = computed(() => (filters.category ? counts.value?.categories.find((c) => c.value === filters.category)?.count : counts.value?.models) ?? 0)
/** Complete, without a photo, to finish: how many of each here. */
const states = ref<Record<"complete" | "nophoto" | "todo", number> | null>(null)
const STATE_NAMES = ["", "complete", "nophoto", "todo"] as const
const stateCount = (s: string) => (!states.value ? null : s ? states.value[s as "todo"] : states.value.complete + states.value.nophoto + states.value.todo)
let statesAsked = 0
async function loadStates() {
  if (home.value) return
  const mine = ++statesAsked
  const { state: _, sort: __, ...query } = params()
  const res = await $fetch<typeof states.value>("/api/models/states", { query }).catch(() => null)
  if (mine === statesAsked) states.value = res
}
const refresh = () => Promise.all([loadStates(), ...(browsing.value ? [] : [load(), loadCollections()])])
watch(browsing, (b) => { if (!b && !models.value.length) load() })
onMounted(() => Promise.all([loadFacets(), refresh(), shortlist.load()]))

// How the models are shown, remembered on this device.
const LOOKS = [["grid", "grid"], ["dense", "dense"], ["rows", "rows"]] as const
const look = ref<"grid" | "dense" | "rows">("grid")
onMounted(() => { try { const v = localStorage.getItem("atelier-look"); if (LOOKS.some(([l]) => l === v)) look.value = v as typeof look.value } catch { /* private browsing */ } })
watch(look, (v) => { try { localStorage.setItem("atelier-look", v) } catch { /* ignore */ } })
const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} ${t("unit.gb")}` : `${Math.max(1, Math.round(n / 1e6))} ${t("unit.mb")}`)

// One click looks at a model beside the grid; its page is one more click away. Small screens go straight to the page.
const peek = ref<number | null>(null)
function lookAt(id: number, e: MouseEvent) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0 || !matchMedia("(min-width: 1180px)").matches || peek.value === id) return
  e.preventDefault()
  peek.value = id
}
function keys(e: KeyboardEvent) {
  if (peek.value === null || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || document.querySelector("dialog[open]")) return
  if (e.key === "Escape") peek.value = null
  const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
  const next = step && models.value[models.value.findIndex((m) => m.id === peek.value) + step]
  if (next) { peek.value = next.id; nextTick(() => { const el = document.querySelector<HTMLElement>(".card.open, tr.open"); el?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true }); el?.scrollIntoView({ block: "nearest" }) }) }
}
onMounted(() => addEventListener("keydown", keys))
onBeforeUnmount(() => removeEventListener("keydown", keys))
watch(models, (list) => { if (peek.value !== null && !list.some((m) => m.id === peek.value)) peek.value = null })

// Selection and bulk edit
const selected = ref<Set<number>>(new Set())
const bulk = reactive({ license: "", creator: "", type: "", category: "", collection: "", addTags: "", removeTags: "" })
const categories = computed(() => [...new Set(["figures", "tabletop", "home", "tools", ...(counts.value?.categories.map((c) => c.value).filter(Boolean) ?? [])])])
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
    const ids = [...selected.value]
    const patch = { license: bulk.license, creator: bulk.creator, type: bulk.type, addTags: tagList(bulk.addTags), removeTags: tagList(bulk.removeTags) }
    type Res = { updated: number; failed: unknown[] }
    let res: Res = { updated: 0, failed: [] }
    if (Object.values(patch).some((v) => v.length)) res = await $fetch<Res>("/api/models/bulk", { method: "POST", body: { ids, patch } })
    // By slices: a proxy gives up on a request that moves a thousand folders.
    if (bulk.category || bulk.collection.trim()) {
      res = { updated: 0, failed: [] }
      for (let i = 0; i < ids.length; i += 50) {
        const part = await $fetch<Res>("/api/models/move", { method: "POST", body: { ids: ids.slice(i, i + 50), category: bulk.category, collection: bulk.collection } })
        res = { updated: res.updated + part.updated, failed: [...res.failed, ...part.failed] }
      }
      refreshCounts()
    }
    message.value = t(res.failed.length ? "bulk.partial" : "bulk.done", { n: res.updated, failed: res.failed.length })
    Object.assign(bulk, { license: "", creator: "", type: "", category: "", collection: "", addTags: "", removeTags: "" })
    await Promise.all([loadFacets(), load()])
  } catch (err: any) {
    message.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <LibraryHome v-if="home" />
  <main v-else :class="{ peeking: peek !== null && !browsing }">
    <header class="pagehead">
      <div>
        <NuxtLink v-if="place" class="up" :to="{ path: '/', query: { view: place === 'creator' ? 'creators' : 'licenses', ...(filters.category ? { category: filters.category } : {}) } }"><AppIcon name="back" :size="18" />{{ t(place === "creator" ? "browse.creators" : "browse.licenses") }}</NuxtLink>
        <h1 v-if="place">{{ title }}</h1>
        <nav v-else class="rooms" :aria-label="t('filter.category')">
          <template v-for="r in rooms" :key="r.value"><h1 v-if="r.value === filters.category">{{ r.name }}</h1><NuxtLink v-else :to="roomLink(r.value)">{{ r.name }}</NuxtLink></template>
        </nav>
        <p class="count num" aria-live="polite">{{ browsing ? t("common.models", { n: (stateCount(filters.state) ?? everything).toLocaleString() }) : loading && !models.length ? t("common.loading") : t("common.models", { n: total.toLocaleString() }) }}</p>
      </div>
      <input v-if="place || filters.q" v-model="filters.q" type="search" class="search" :aria-label="t('index.searchPlaceholder')" :placeholder="place ? t('list.searchIn', { name: title }) : t('list.search')" />
    </header>

    <div class="states" role="group" :aria-label="t('state.title')">
      <button v-for="s in STATE_NAMES" :key="s" :aria-pressed="filters.state === s" :title="s ? t(`state.${s}.about`) : undefined" @click="filters.state = s">{{ t(s ? `state.${s}` : "state.all") }} <span class="num">{{ stateCount(s)?.toLocaleString() }}</span></button>
    </div>
    <p v-if="filters.state" class="muted about">{{ t(`state.${filters.state}.about`) }}</p>

    <div class="toolbar">
      <span v-if="!place && !filters.q" class="seg" role="group" :aria-label="t('browse.view')">
        <button v-for="[v, name] in views" :key="v" :aria-pressed="wall === v" @click="show({ view: v })">{{ name }}</button>
      </span>
      <select v-if="!place" v-model="filters.universe" :class="{ set: filters.universe }" :aria-label="t('browse.family')"><option value="">{{ t("browse.everyFamily") }}</option><option v-for="f in FAMILIES" :key="f" :value="f">{{ t(`universe.${f}`) }}</option></select>
      <template v-if="!browsing">
        <select v-if="place && neighbours.length" v-model="filters[neighbourKey]" :class="{ set: filters[neighbourKey] }" :aria-label="t(`filter.${neighbourKey}`)"><option value="">{{ t(neighbourKey === "creator" ? "index.allCreators" : "index.allLicenses") }}</option><option v-for="c in neighbours" :key="c.value" :value="c.value || NONE">{{ c.label }} ({{ c.count }})</option></select>
        <select v-if="place && collections.length" v-model="filters.collection" :class="{ set: filters.collection }" :aria-label="t('browse.collections')"><option value="">{{ t("browse.allCollections") }}</option><option v-for="c in collections" :key="c.value" :value="c.value">{{ c.label }} ({{ c.count }})</option></select>
        <button :aria-expanded="showFilters" @click="showFilters = !showFilters">{{ t("index.filters") }}<template v-if="hiddenFilters"> ({{ hiddenFilters }})</template></button>
        <button v-if="extra.length" class="ghost" @click="leavePlace">{{ t("index.reset") }}</button>
      </template>
      <span class="end">
        <button v-if="facets?.nsfw" class="ghost" :class="{ on: filters.nsfw === 'show' }" :aria-pressed="filters.nsfw === 'show'" :title="t('index.showNsfw', { n: facets.nsfw })" @click="filters.nsfw = filters.nsfw === 'show' ? '' : 'show'">NSFW</button>
        <select v-if="browsing" v-model="filters.sort" :aria-label="t('index.sort')"><option value="">{{ t("browse.fullest") }}</option><option value="name">{{ t("index.sortName") }}</option></select>
        <template v-else>
          <select v-model="filters.sort" :aria-label="t('index.sort')">
            <option value="">{{ t("index.sortName") }}</option>
            <option v-for="s in ['recent', 'license', 'creator', 'size']" :key="s" :value="s">{{ t(`index.sort.${s}`) }}</option>
          </select>
          <span class="seg looks" role="group" :aria-label="t('list.look')">
            <button v-for="[l, icon] in LOOKS" :key="l" :aria-pressed="look === l" :aria-label="t(`list.look.${l}`)" :title="t(`list.look.${l}`)" @click="look = l"><AppIcon :name="icon" /></button>
          </span>
          <button @click="selecting ? stopSelecting() : (selecting = true)">{{ selecting ? t("common.cancel") : t("bulk.select") }}</button>
        </template>
      </span>
    </div>

    <LibraryFolders v-if="browsing" :by="filters.view === 'creators' ? 'creator' : 'license'" :category="filters.category" :universe="filters.universe" :state="filters.state" :nsfw="filters.nsfw === 'show'" :alpha="filters.sort === 'name'" />

    <template v-else>
      <form v-if="showFilters" class="panel filters" @submit.prevent>
        <label>{{ t("filter.type") }}
          <select v-model="filters.type"><option value="">{{ t("filter.any") }}</option><option v-for="f in facets?.types" :key="f.value" :value="f.value">{{ tType(f.value) }} ({{ f.count }})</option></select>
        </label>
        <label>{{ t("filter.tag") }}
          <select v-model="filters.tag"><option value="">{{ t("filter.any") }}</option><option :value="NONE">{{ t("index.noTag") }}</option><option v-for="f in facets?.tags" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option></select>
        </label>
        <label>{{ t("filter.completeness") }}
          <select v-model="filters.completeness"><option value="">{{ t("filter.any") }}</option><option v-for="f in facets?.completions" :key="f.value" :value="f.value">{{ tCompleteness(f.value) }} ({{ f.count }})</option></select>
        </label>
      </form>

      <p v-if="error" class="panel bad">{{ error }}</p>
      <p v-if="message" class="panel" role="status">{{ message }}</p>

      <form v-if="selecting" class="panel bulk" @submit.prevent="applyBulk">
        <div class="line">
          <strong>{{ t("bulk.selected", { n: selected.size }) }}</strong>
          <button type="button" class="small" @click="selectAll">{{ t("bulk.selectAll", { n: total }) }}</button>
          <button type="button" class="small" :disabled="!selected.size" @click="selected = new Set()">{{ t("bulk.selectNone") }}</button>
        </div>
        <div class="fields">
          <input v-model="bulk.license" list="known-licenses" :placeholder="t('model.placeholderLicense')" :aria-label="t('model.placeholderLicense')" />
          <input v-model="bulk.creator" list="known-creators" :placeholder="t('model.placeholderCreator')" :aria-label="t('model.placeholderCreator')" />
          <input v-model="bulk.type" list="known-types" :placeholder="t('model.placeholderType')" :aria-label="t('model.placeholderType')" />
          <select v-model="bulk.category" :aria-label="t('filter.category')"><option value="">{{ t("bulk.category") }}</option><option v-for="c in categories" :key="c" :value="c">{{ categoryName(c) }}</option></select>
          <input v-model="bulk.collection" :placeholder="t('filter.collection')" :aria-label="t('filter.collection')" />
          <input v-model="bulk.addTags" :placeholder="t('bulk.addTags')" :aria-label="t('bulk.addTags')" />
          <input v-model="bulk.removeTags" :placeholder="t('bulk.removeTags')" :aria-label="t('bulk.removeTags')" />
          <button class="primary" :disabled="saving || !selected.size || bulkEmpty">{{ saving ? "…" : t("bulk.apply") }}</button>
        </div>
        <p class="small muted">{{ t("bulk.hint") }}</p>
        <datalist id="known-licenses"><option v-for="f in facets?.licenses" :key="f.value" :value="f.value" /></datalist>
        <datalist id="known-creators"><option v-for="f in facets?.creators" :key="f.value" :value="f.value" /></datalist>
        <datalist id="known-types"><option v-for="f in facets?.types" :key="f.value" :value="f.value" /></datalist>
      </form>

      <div v-if="!loading && !error && models.length === 0" class="blank"><strong>{{ active.length || filters.q ? t("index.noMatch") : t("index.empty") }}</strong><button v-if="active.length || filters.q" @click="filters.q = ''; leavePlace()">{{ t("index.reset") }}</button></div>

      <div class="split">
        <div>
          <table v-if="look === 'rows' && models.length" class="rows">
            <thead><tr><th v-if="selecting"><span class="sr">{{ t("bulk.select") }}</span></th><th /><th>{{ t("list.name") }}</th><th v-if="!filters.license">{{ t("filter.license") }}</th><th v-if="!filters.creator">{{ t("filter.creator") }}</th><th>{{ t("filter.type") }}</th><th class="r">{{ t("list.files") }}</th><th class="r">{{ t("peek.size") }}</th></tr></thead>
            <tbody>
              <tr v-for="m in models" :key="m.id" :class="{ open: peek === m.id }">
                <td v-if="selecting"><input type="checkbox" :checked="selected.has(m.id)" :aria-label="m.name" @change="toggle(m.id)" /></td>
                <td class="thumb"><ModelPicture :cover="m.cover_url" :drawing="m.render_url" :seed="m.id" /></td>
                <td><NuxtLink :to="`/models/${m.id}`" @click.capture="lookAt(m.id, $event)">{{ m.name }}</NuxtLink></td>
                <td v-if="!filters.license">{{ m.license }}</td><td v-if="!filters.creator">{{ nobody(m.creator) ? "" : m.creator }}</td><td>{{ m.type ? tType(m.type) : "" }}</td>
                <td class="r num">{{ m.mesh_count }}</td><td class="r num">{{ size(m.total_size) }}</td>
              </tr>
            </tbody>
          </table>
          <div v-else class="cards" :class="look">
            <ModelCard v-for="m in models" :key="m.id" :model="m" :subtitle="look === 'dense' ? '' : subtitle(m)" :selecting="selecting" :picked="selected.has(m.id)" :open="peek === m.id" @toggle="toggle(m.id)" @look="lookAt(m.id, $event)" />
          </div>
          <p v-if="models.length < total" class="more"><button :disabled="loading" @click="load(true)">{{ loading ? "…" : t("index.more", { shown: models.length, total }) }}</button></p>
        </div>
        <ModelPeek v-if="peek !== null" :id="peek" @close="peek = null" />
      </div>
    </template>
  </main>
</template>

<style scoped>
.up { display: inline-flex; align-items: center; gap: 0.3rem; margin: 0 0 0.5rem -0.2rem; color: var(--muted); font-size: 1.05rem; font-weight: 600; }
.rooms { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.2rem 1.8rem; }
.rooms a { color: var(--muted); font-size: 1.6rem; font-weight: 700; letter-spacing: -0.035em; }
.rooms a:hover { color: var(--text); text-decoration: none; }
.pagehead h1 { font-size: clamp(2.6rem, 5vw, 4.4rem); }
.states { display: flex; gap: 0.5rem; margin-bottom: 0.9rem; overflow-x: auto; scrollbar-width: none; padding: 3px; margin-inline: -3px; }
.states button { flex: none; min-height: 2.75rem; border: 0; background: var(--panel-2); font-weight: 600; }
.states button[aria-pressed="true"] { background: var(--text); color: var(--bg); }
.states .num { font-weight: 400; opacity: 0.8; margin-left: 0.25rem; }
.about { margin: 0 0 0.9rem; }
.line { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; }
.looks button { padding: 0.36rem 0.5rem; }
.filters { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 0.9rem; align-items: end; }
.filters label { display: grid; gap: 0.25rem; font-size: 0.86rem; color: var(--muted); }
.bulk { position: sticky; top: 0.6rem; z-index: 5; }
.bulk .line { margin-bottom: 0.6rem; }
.fields { display: flex; gap: 0.5rem; flex-wrap: wrap; }
.fields input { flex: 1; min-width: 150px; }
.bulk p { margin: 0.5rem 0 0; }
.split { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.6rem; align-items: start; }
.peeking .split { grid-template-columns: minmax(0, 1fr) 21.5rem; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(225px, 1fr)); gap: 1rem; }
.cards.dense { grid-template-columns: repeat(auto-fill, minmax(136px, 1fr)); gap: 0.6rem; font-size: 0.8rem; --r-p: 14px; }
.rows { background: var(--panel); border-radius: var(--r-l); }
.rows .thumb { width: 3.4rem; padding: 0.25rem 0.6rem; }
.rows .thumb .picture { border-radius: var(--r-s); }
.rows a { color: var(--text); font-weight: 600; }
.rows tr.open { background: var(--accent-soft); }
.r { text-align: right; }
.more { text-align: center; margin-top: 1.6rem; }
@media (max-width: 1179px) { .peeking .split { grid-template-columns: minmax(0, 1fr); } .peek { display: none; } }
@media (max-width: 900px) {
  .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.7rem; }
  .rooms a { font-size: 1.25rem; }
  .cards.dense { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .rows th:nth-child(n+3), .rows td:nth-child(n+3):not(:nth-child(3)) { display: none; }
}
</style>
