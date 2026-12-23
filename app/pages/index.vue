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
const shortlist = useShortlist()
const showFilters = ref(false) // small screens only
const active = computed(() => KEYS.filter((k) => filters[k] && !["q", "sort", "nsfw"].includes(k)))
function label(k: (typeof KEYS)[number]) {
  const v = filters[k]
  if (v === NONE) return t(k === "license" ? "index.noLicense" : "index.noTag")
  return k === "type" ? tType(v) : k === "completeness" ? tCompleteness(v) : v
}
onMounted(() => Promise.all([loadFacets(), load(), shortlist.load()]))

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
  <main class="library">
    <aside :class="{ open: showFilters }">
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
        <button class="only-small" :aria-expanded="showFilters" @click="showFilters = !showFilters">{{ t("index.filters") }}<template v-if="active.length"> ({{ active.length }})</template></button>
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
              <span class="small muted">{{ [m.license, m.creator].filter(Boolean).join(" · ") }}</span>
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
    </section>
  </main>
</template>

<script lang="ts">
import { NuxtLink as NuxtLinkComponent } from "#components"
</script>

<style scoped>
.library { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 1.6rem; align-items: start; }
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
  .library { grid-template-columns: minmax(0, 1fr); gap: 0; }
  aside { position: static; display: none; margin-bottom: 0.8rem; }
  aside.open { display: block; }
  .only-small { display: block; }
  .right { margin-left: 0; width: 100%; }
}
</style>
