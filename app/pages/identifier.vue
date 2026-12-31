<script setup lang="ts">
import type { Scored } from "~~/shared/identify"

interface Filing { name: string; creator: string; license: string; collection: string }
interface Item { id: number; name: string; license: string | null; creator: string | null; collection: string | null; path: string; mesh_count: number; status: string | null; query: string | null; note: string | null; candidates: Scored[]; proposed: Filing | null; cover_url: string | null; render_url: string | null }
interface Move { id: number; model_id: number; from_path: string; to_path: string; by: string; name_after: string; undone_at: string | null }
type List = "found" | "unknown" | "skipped"
interface Page { mode: "off" | "propose" | "auto"; list: List; counts: Record<List, number>; waiting: number; left: number; total: number; ids: number[]; packs: Array<{ value: string; count: number }>; sources: Array<{ ready: boolean }>; items: Item[]; moves: Move[] }
type Facet = { value: string; count: number }

const { t } = useI18n()
const { nobody } = useLibraryNames()
const { refresh } = useOverview()
const data = ref<Page | null>(null)
const names = ref<{ licenses: Facet[]; creators: Facet[] }>({ licenses: [], creators: [] })
const message = ref("")
const list = ref<List | "">("")
const pack = ref("")
const q = ref("")
const failure = (err: any) => t("common.failed", { msg: err.data?.statusMessage ?? err.statusMessage ?? err.message })
const short = (p: string) => p.split("/").slice(-5).join(" / ")

let request = 0
async function load(more = false) {
  const mine = ++request
  try {
    const page = await $fetch<Page>("/api/identify", { query: { list: list.value || undefined, pack: pack.value || undefined, q: q.value || undefined, offset: more ? data.value?.items.length : 0 } })
    if (mine !== request) return
    if (more && data.value) page.items = [...data.value.items, ...page.items.filter((i) => !data.value!.items.some((o) => o.id === i.id))]
    data.value = page
    if (!list.value) list.value = page.list
    chosen.value = new Set([...chosen.value].filter((id) => page.ids.includes(id)))
  } catch (err: any) { message.value = failure(err) }
}
onMounted(() => Promise.all([load(), $fetch<any>("/api/facets").then((f) => { names.value = f }).catch(() => {})]))
function go(l: List) { message.value = ""; list.value = l; pack.value = ""; open.value = null; chosen.value = new Set(); load() }
let wait: ReturnType<typeof setTimeout>
watch(q, () => { clearTimeout(wait); wait = setTimeout(load, 250) })
onBeforeUnmount(() => clearTimeout(wait))
const robot = computed(() => {
  const d = data.value
  if (!d) return ""
  return d.mode === "off" ? t("identify.robot.off") : !d.sources.some((s) => s.ready) ? t("identify.robot.blind") : d.left ? t("identify.robot.busy", { n: d.left }) : t("identify.robot.done")
})

// Several at once: the same creator or license for all, or as they are.
const chosen = ref<Set<number>>(new Set())
const many = reactive({ creator: "", license: "" })
const busy = ref(false)
function toggle(id: number) { const s = new Set(chosen.value); if (!s.delete(id)) s.add(id); chosen.value = s; open.value = null }
const every = computed(() => !!data.value?.ids.length && chosen.value.size === data.value.ids.length)
async function fileMany() {
  busy.value = true
  message.value = ""
  try {
    const res = await $fetch<{ filed: number; failed: unknown[] }>("/api/identify/file", { method: "POST", body: { ids: [...chosen.value], ...many } })
    message.value = t(res.failed.length ? "identify.filedSome" : "identify.filedMany", { n: res.filed, failed: res.failed.length })
    chosen.value = new Set()
    many.creator = many.license = ""
    open.value = null
    await Promise.all([load(), refresh()])
  } catch (err: any) { message.value = failure(err) } finally { busy.value = false }
}

// One model beside the grid: the pages found, its names, one button.
const open = ref<Item | null>(null)
const form = reactive({ name: "", creator: "", license: "", collection: "", candidate: null as string | null, query: "" })
function look(i: Item) {
  chosen.value = new Set() // one thing at a time
  open.value = i
  const best = i.candidates.find((c) => c.same)
  Object.assign(form, { name: i.proposed?.name ?? i.name, creator: i.proposed?.creator ?? (nobody(i.creator) ? "" : i.creator), license: i.proposed?.license ?? i.license ?? "", collection: i.proposed?.collection ?? "Uncategorized", candidate: null, query: i.query ?? "" })
  if (best) choose(best)
}
function choose(c: Scored) {
  if (form.candidate === c.url) { form.candidate = null; return }
  form.candidate = c.url
  form.name = c.title
  if (c.creator) form.creator = c.creator
}
async function act(action: () => Promise<unknown>) {
  busy.value = true
  message.value = ""
  const at = data.value!.items.findIndex((o) => o.id === open.value!.id)
  try {
    await action()
    await Promise.all([load(), refresh()])
    const next = data.value!.items[Math.min(at, data.value!.items.length - 1)]
    next ? look(next) : (open.value = null)
  } catch (err: any) { message.value = failure(err) } finally { busy.value = false }
}
const accept = () => act(async () => {
  const { query: _, ...body } = form
  const res = await $fetch<{ target: string }>(`/api/identify/${open.value!.id}/accept`, { method: "POST", body })
  message.value = t("identify.filed", { path: short(res.target) })
})
const skip = () => act(() => $fetch(`/api/identify/${open.value!.id}/skip`, { method: "POST" }))
async function searchAgain() {
  const id = open.value!.id
  busy.value = true
  message.value = ""
  try {
    await $fetch(`/api/identify/${id}/search`, { method: "POST", body: { query: form.query } })
    await load()
    const i = data.value!.items.find((x) => x.id === id)
    if (i) look(i)
    else { list.value = "found"; await load(); const f = data.value!.items.find((x) => x.id === id); if (f) look(f) }
  } catch (err: any) { message.value = failure(err) } finally { busy.value = false }
}
async function undo(m: Move) {
  try { await $fetch(`/api/identify/undo/${m.id}`, { method: "POST" }); await Promise.all([load(), refresh()]) } catch (err: any) { message.value = failure(err) }
}
const subtitle = (i: Item) => (i.license && i.license !== "Original" ? i.license : "")
</script>

<template>
  <main>
    <h1>{{ t("nav.identify") }}</h1>
    <p v-if="!data" class="muted">{{ message || t("common.loading") }}</p>
    <template v-else>
      <div class="toolbar">
        <span class="seg" role="group" :aria-label="t('nav.identify')">
          <button v-for="l in (['found', 'unknown', 'skipped'] as const)" :key="l" :aria-pressed="data.list === l" @click="go(l)">{{ t(`identify.list.${l}`) }} <span class="num muted">{{ data.counts[l].toLocaleString() }}</span></button>
        </span>
        <select v-if="data.packs.length > 1 || pack" v-model="pack" :class="{ set: pack }" :aria-label="t('identify.pack')" @change="chosen = new Set(); load()">
          <option value="">{{ t("identify.everyPack") }}</option>
          <option v-for="p in data.packs.filter((x) => x.value)" :key="p.value" :value="p.value">{{ p.value === "Uncategorized" ? t("identify.noPack") : p.value }} ({{ p.count }})</option>
        </select>
        <button v-if="data.ids.length" @click="open = null; chosen = every ? new Set() : new Set(data.ids)">{{ every ? t("identify.pickNone") : t("identify.pickAll") }}</button>
        <span class="end"><input v-model="q" type="search" :aria-label="t('identify.search')" :placeholder="t('identify.search')" /></span>
      </div>
      <p class="small muted state">{{ robot }} <NuxtLink to="/reglages#robot">{{ t("identify.setup") }}</NuxtLink></p>
      <p v-if="message" class="panel" role="status">{{ message }}</p>

      <div v-if="!data.items.length" class="blank"><strong>{{ data.waiting ? t("identify.emptyList") : t("identify.emptyAll") }}</strong></div>
      <div v-else class="split" :class="{ beside: open }">
        <div>
          <div class="cards">
            <article v-for="i in data.items" :key="i.id" class="card" :class="{ picked: chosen.has(i.id), open: open?.id === i.id }">
              <button class="face" :aria-label="t('identify.look', { name: i.name })" @click="look(i)">
                <ModelPicture :cover="i.cover_url" :drawing="i.render_url" :seed="i.id" />
                <strong>{{ i.name }}</strong>
              </button>
              <span v-if="subtitle(i)" class="small muted">{{ subtitle(i) }}</span>
              <span v-if="i.candidates.some((c) => c.same)" class="badge ok">{{ t("identify.samePhoto") }}</span>
              <input type="checkbox" class="tick" :checked="chosen.has(i.id)" :aria-label="t('identify.choose', { name: i.name })" @change="toggle(i.id)" />
            </article>
          </div>
          <p v-if="data.total > data.items.length" class="more"><button @click="load(true)">{{ t("index.more", { shown: data.items.length, total: data.total }) }}</button></p>
        </div>

        <aside v-if="open" class="side" :aria-label="open.name">
          <button class="ghost shut" :aria-label="t('peek.close')" @click="open = null"><AppIcon name="close" /></button>
          <NuxtLink :to="`/models/${open.id}`"><ModelPicture :key="open.id" :cover="open.cover_url" :drawing="open.render_url" :seed="open.id" /></NuxtLink>
          <p class="small muted path">{{ short(open.path) }}</p>
          <p v-if="open.note" class="small bad">{{ open.note }}</p>
          <form @submit.prevent="accept">
            <label>{{ t("identify.name") }}<input v-model="form.name" required /></label>
            <label>{{ t("identify.license") }}<input v-model="form.license" list="all-licenses" /></label>
            <label>{{ t("identify.creatorOptional") }}<input v-model="form.creator" list="all-creators" /></label>
            <div class="acts"><button class="primary" :disabled="busy">{{ t("identify.file") }}</button><button v-if="data.list !== 'skipped'" type="button" :disabled="busy" @click="skip">{{ t("identify.later") }}</button></div>
          </form>
          <h2>{{ t("identify.pick") }}</h2>
          <p v-if="!open.candidates.length" class="small muted">{{ t("identify.none") }}</p>
          <ul v-else>
            <li v-for="c in open.candidates" :key="c.url" :class="{ on: form.candidate === c.url }">
              <button type="button" :aria-pressed="form.candidate === c.url" @click="choose(c)">
                <img v-if="c.image" :src="c.image" alt="" loading="lazy" referrerpolicy="no-referrer" /><span v-else class="blankpic" />
                <span><span class="title">{{ c.title }}</span><span class="small muted">{{ c.creator ?? t("identify.noCreator") }}</span><span v-if="c.same" class="badge ok">{{ t("identify.samePhoto") }}</span></span>
              </button>
              <a class="small" :href="c.url" target="_blank" rel="noopener noreferrer">{{ c.site }}</a>
            </li>
          </ul>
          <form class="again" @submit.prevent="searchAgain">
            <input v-model="form.query" :aria-label="t('identify.query')" :placeholder="t('identify.query')" />
            <button :disabled="busy || !data.sources.some((s) => s.ready)">{{ t("identify.again") }}</button>
          </form>
        </aside>
      </div>

      <form v-if="chosen.size" class="dock" @submit.prevent="fileMany">
        <strong class="num">{{ t("identify.chosen", { n: chosen.size }) }}</strong>
        <input v-model="many.creator" list="all-creators" :placeholder="t('identify.creatorOptional')" :aria-label="t('identify.creatorOptional')" />
        <input v-model="many.license" list="all-licenses" :placeholder="t('identify.licenseKeep')" :aria-label="t('identify.licenseKeep')" />
        <button class="primary" :disabled="busy">{{ busy ? "…" : t("identify.fileMany") }}</button>
        <button type="button" class="ghost" :aria-label="t('identify.pickNone')" @click="chosen = new Set()"><AppIcon name="close" /></button>
      </form>
      <datalist id="all-creators"><option v-for="c in names.creators.filter((x) => !nobody(x.value))" :key="c.value" :value="c.value" /></datalist>
      <datalist id="all-licenses"><option v-for="l in names.licenses" :key="l.value" :value="l.value" /></datalist>

      <details v-if="data.moves.length" class="moves">
        <summary>{{ t("identify.moves") }}</summary>
        <div class="panel">
          <div v-for="m in data.moves" :key="m.id" class="move small">
            <span><NuxtLink :to="`/models/${m.model_id}`">{{ m.name_after }}</NuxtLink> <span class="muted">{{ m.by === "robot" ? t("identify.byRobot") : t("identify.byYou") }}</span><br /><span class="muted path">{{ short(m.to_path) }}</span></span>
            <span v-if="m.undone_at" class="muted">{{ t("identify.undone") }}</span>
            <button v-else @click="undo(m)">{{ t("identify.undo") }}</button>
          </div>
        </div>
      </details>
    </template>
  </main>
</template>

<style scoped>
.toolbar { margin-bottom: 0.7rem; }
.toolbar input { width: 19rem; max-width: 100%; }
.state { margin: 0 0 1.2rem; }
.split { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.6rem; align-items: start; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 1.3rem 1rem; }
.card { position: relative; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 0.15rem; }
.face { display: block; width: 100%; padding: 0; border: 0; background: none; text-align: left; }
.face .picture { border-radius: var(--r-m); background: var(--panel); }
.face strong { display: block; margin-top: 0.5rem; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
.face:hover strong { color: var(--accent); }
.picked .picture, .open .picture { outline: 3px solid var(--accent); outline-offset: 2px; }
.tick { position: absolute; top: 0.6rem; left: 0.6rem; width: 1.3rem; height: 1.3rem; cursor: pointer; }
.more { text-align: center; margin-top: 1.6rem; }
.side { position: relative; background: var(--panel); border-radius: var(--r-l); padding: 1rem; }
.side .picture { border-radius: var(--r-m); }
.shut { position: absolute; z-index: 1; top: 1.4rem; right: 1.4rem; background: var(--panel); padding: 0.4rem; }
.path { overflow-wrap: anywhere; margin: 0.5rem 0 0.8rem; }
.side form:not(.again) { display: grid; gap: 0.6rem; }
.side label { display: grid; gap: 0.2rem; font-size: 0.86rem; color: var(--muted); }
.acts { display: flex; gap: 0.5rem; margin-top: 0.2rem; }
.acts .primary { flex: 1; }
.side h2 { font-size: 1rem; margin: 1.3rem 0 0.5rem; }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.35rem; }
li { display: flex; align-items: center; gap: 0.5rem; border-radius: var(--r-b); padding-right: 0.5rem; }
li:hover { background: var(--panel-2); }
li.on { background: var(--accent-soft); }
li button { flex: 1; min-width: 0; display: flex; gap: 0.7rem; align-items: center; text-align: left; padding: 0.35rem; border: 0; background: none; }
li img, .blankpic { width: 3.6rem; height: 3.6rem; flex: none; object-fit: cover; border-radius: var(--r-s); background: var(--panel-2); }
.title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.25; }
li .muted { display: block; }
.again { display: flex; gap: 0.4rem; margin-top: 0.9rem; }
.again input { flex: 1; min-width: 0; }
.dock { position: sticky; bottom: 1rem; z-index: 6; display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; margin-top: 1.5rem; padding: 0.7rem 0.9rem; border-radius: var(--r-l); background: var(--panel); border: 1px solid var(--border); box-shadow: 0 10px 34px -12px var(--veil); }
.dock input { flex: 1 1 13rem; min-width: 0; }
.moves { margin-top: 2rem; }
.moves summary { cursor: pointer; color: var(--muted); margin-bottom: 0.7rem; }
.move { display: flex; justify-content: space-between; gap: 1rem; align-items: center; padding: 0.5rem 0; border-bottom: 1px solid var(--border); }
.move:last-child { border: 0; }
.move .path { margin: 0; }
@media (min-width: 1100px) {
  .beside { grid-template-columns: minmax(0, 1fr) 23rem; }
  .side { position: sticky; top: 1.2rem; max-height: calc(100vh - 2.4rem); overflow-y: auto; scrollbar-width: thin; }
}
@media (max-width: 1099px) { .side { grid-row: 1; } }
@media (max-width: 900px) { .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } .toolbar input { width: 100%; } .toolbar .end { width: 100%; } }
</style>
