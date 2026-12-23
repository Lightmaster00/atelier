<script setup lang="ts">
import type { Scored } from "~~/shared/identify"

interface Filing { name: string; creator: string; license: string; collection: string }
interface Item { id: number; name: string; license: string | null; creator: string | null; collection: string | null; path: string; query: string | null; note: string | null; candidates: Scored[]; proposed: Filing | null; cover: string | null; drawing: string | null }
interface Source { id: string; label: string; ready: boolean; used: number; per_day: number; error: string | null; paused: boolean; fields: Array<{ key: string; secret: boolean; set: boolean; value: string }> }
interface Move { id: number; model_id: number; from_path: string; to_path: string; by: string; name_before: string; name_after: string; undone_at: string | null }
interface Page { mode: "off" | "propose" | "auto"; waiting: number; unknown: number; filed: number; counts: Record<string, number>; sources: Source[]; items: Item[]; moves: Move[] }

const { t } = useI18n()
const data = ref<Page | null>(null)
const message = ref("")
const status = ref<"proposed" | "nothing" | "skipped" | "failed">("proposed")
const busy = ref<number | string | null>(null)
const forms = reactive<Record<number, Filing & { candidate: string | null; query: string }>>({})
const keys = reactive<Record<string, string>>({})
const failure = (err: any) => t("common.failed", { msg: err.statusMessage ?? err.message })

function formFor(i: Item) {
  forms[i.id] ??= {
    name: i.proposed?.name ?? i.name, creator: i.proposed?.creator ?? i.creator?.replace(/^Inconnu$/, "") ?? "", license: i.proposed?.license ?? i.license ?? "",
    collection: i.proposed?.collection ?? i.collection ?? "Uncategorized", candidate: null, query: i.query ?? "",
  }
  return forms[i.id]!
}
async function load(more = false) {
  try {
    const page = await $fetch<Page>("/api/identify", { query: { status: status.value, offset: more ? data.value?.items.length : 0 } })
    if (more && data.value) page.items = [...data.value.items, ...page.items.filter((i) => !data.value!.items.some((o) => o.id === i.id))]
    page.items.forEach(formFor)
    for (const f of page.sources.flatMap((s) => s.fields)) keys[f.key] ??= f.value
    data.value = page
  } catch (err: any) { message.value = failure(err) }
}
const sourcesOpen = ref(false) // open at first when nothing is set, then left to the user
onMounted(async () => { await load(); sourcesOpen.value = !ready.value })
watch(status, () => load())

function choose(i: Item, c: Scored) {
  const f = formFor(i)
  const off = f.candidate === c.url
  f.candidate = off ? null : c.url
  if (off) return
  f.name = c.title
  if (c.creator) f.creator = c.creator
}
async function act(i: Item, action: () => Promise<unknown>) {
  busy.value = i.id
  message.value = ""
  try {
    await action()
    data.value!.items = data.value!.items.filter((o) => o.id !== i.id)
    delete forms[i.id]
    if (data.value!.items.length < 3) await load()
  } catch (err: any) { message.value = failure(err) } finally { busy.value = null }
}
const accept = (i: Item) => act(i, async () => {
  const { query, ...body } = forms[i.id]!
  const res = await $fetch<{ target: string }>(`/api/identify/${i.id}/accept`, { method: "POST", body })
  message.value = t("identify.filed", { path: short(res.target) })
})
const skip = (i: Item) => act(i, () => $fetch(`/api/identify/${i.id}/skip`, { method: "POST" }))
async function searchAgain(i: Item) {
  busy.value = i.id
  message.value = ""
  try {
    const query = forms[i.id]!.query
    await $fetch(`/api/identify/${i.id}/search`, { method: "POST", body: { query } })
    delete forms[i.id]
    await load()
  } catch (err: any) { message.value = failure(err) } finally { busy.value = null }
}
async function undo(m: Move) {
  busy.value = `undo${m.id}`
  try { await $fetch(`/api/identify/undo/${m.id}`, { method: "POST" }); await load() } catch (err: any) { message.value = failure(err) } finally { busy.value = null }
}
async function setMode(mode: Page["mode"]) {
  try { await $fetch("/api/identify/settings", { method: "PUT", body: { mode } }); await load() } catch (err: any) { message.value = failure(err) }
}
const results = reactive<Record<string, string>>({})
async function saveSource(s: Source) {
  busy.value = s.id
  results[s.id] = ""
  try {
    // An untouched secret is left alone.
    const body = Object.fromEntries(s.fields.filter((f) => !f.secret || keys[f.key]).map((f) => [f.key, keys[f.key] ?? ""]))
    await $fetch("/api/identify/settings", { method: "PUT", body })
    for (const f of s.fields) if (f.secret) keys[f.key] = ""
    await load()
    if (!data.value?.sources.find((x) => x.id === s.id)?.ready) return
    const r = await $fetch<{ ok: boolean; found?: number; error?: string }>("/api/identify/test", { method: "POST", body: { source: s.id } })
    results[s.id] = r.ok ? t("identify.testOk", { n: r.found ?? 0 }) : sourceError(r.error ?? "")
    await load()
  } catch (err: any) { results[s.id] = failure(err) } finally { busy.value = null }
}
async function removeKeys(s: Source) {
  await $fetch("/api/identify/settings", { method: "PUT", body: Object.fromEntries(s.fields.map((f) => [f.key, ""])) }).catch((err) => { results[s.id] = failure(err) })
  for (const f of s.fields) keys[f.key] = ""
  await load()
}
const sourceError = (e: string) => (e === "refused" || /HTTP 40[13]/.test(e) ? t("identify.errRefused") : e === "json-disabled" ? t("identify.errJson") : t("identify.errOther", { msg: e }))
const total = computed(() => data.value?.counts[status.value] ?? 0)
const ready = computed(() => data.value?.sources.filter((s) => s.ready).length ?? 0)
const HELP: Record<string, string> = { cults: "https://cults3d.com/en/api", myminifactory: "https://www.myminifactory.com/pages/for-developers", thingiverse: "https://www.thingiverse.com/developers", searxng: "https://docs.searxng.org/" }
const short = (p: string) => p.split("/").slice(-5).join(" / ")
</script>

<template>
  <main>
    <h1>{{ t("nav.identify") }}</h1>
    <p v-if="!data" class="muted">{{ message || t("common.loading") }}</p>
    <template v-else>
      <p class="lead">{{ t("identify.state", { waiting: data.waiting, unknown: data.unknown, done: data.filed }) }}</p>
      <div class="modes" role="group" :aria-label="t('identify.mode')">
        <button v-for="m in (['off', 'propose', 'auto'] as const)" :key="m" :aria-pressed="data.mode === m" @click="setMode(m)">{{ t(`identify.mode.${m}`) }}</button>
      </div>
      <p class="small muted">{{ t(`identify.modeHint.${data.mode}`) }} <template v-if="data.mode !== 'off' && !ready">{{ t("identify.noSource") }}</template></p>
      <p v-if="message" class="panel small" role="status">{{ message }}</p>

      <details class="panel" :open="sourcesOpen" @toggle="sourcesOpen = ($event.target as HTMLDetailsElement).open">
        <summary><strong>{{ t("identify.sources", { n: ready, total: data.sources.length }) }}</strong></summary>
        <form v-for="s in data.sources" :key="s.id" class="source" @submit.prevent="saveSource(s)">
          <div class="what">
            <strong>{{ s.label }}</strong>
            <span v-if="s.ready" class="badge" :class="s.paused ? 'warn' : 'ok'">{{ s.paused ? t("identify.paused") : t("identify.used", { n: s.used, max: s.per_day }) }}</span><br />
            <span class="small muted">{{ t(`identify.about.${s.id}`) }} <a :href="HELP[s.id]" target="_blank" rel="noopener noreferrer">{{ t("identify.howTo") }}</a></span>
          </div>
          <label v-for="f in s.fields" :key="f.key" class="small">{{ t(`identify.field.${f.key}`) }}<br />
            <input v-model="keys[f.key]" :type="f.secret ? 'password' : 'text'" :placeholder="f.secret && f.set ? '••••••••' : ''" autocomplete="off" spellcheck="false" />
          </label>
          <button class="small" :disabled="busy === s.id">{{ busy === s.id ? "…" : t("identify.saveTest") }}</button>
          <button v-if="s.fields.some((f) => f.set)" type="button" class="ghost small" @click="removeKeys(s)">{{ t("common.delete") }}</button>
          <p v-if="results[s.id] || (s.paused && s.error)" class="small result" role="status">{{ results[s.id] || sourceError(s.error!) }}</p>
        </form>
      </details>

      <div class="tabs" role="group" :aria-label="t('nav.identify')">
        <button v-for="s in (['proposed', 'nothing', 'skipped', 'failed'] as const)" v-show="s === 'proposed' || data.counts[s]" :key="s" :aria-pressed="status === s" @click="status = s">{{ t(`identify.tab.${s}`, { n: data.counts[s] ?? 0 }) }}</button>
      </div>

      <article v-for="i in data.items" :key="i.id" class="panel item">
        <div class="mine">
          <NuxtLink :to="`/models/${i.id}`"><ModelPicture :cover="i.cover" :drawing="i.drawing" /></NuxtLink>
          <strong>{{ i.name }}</strong>
          <span class="small muted path">{{ short(i.path) }}</span>
          <span v-if="i.note" class="badge bad">{{ i.note }}</span>
        </div>
        <div class="right">
          <div v-if="i.candidates.length" class="candidates" role="group" :aria-label="t('identify.pick')">
            <div v-for="c in i.candidates" :key="c.url" class="candidate" :class="{ on: forms[i.id]?.candidate === c.url }">
              <button type="button" :aria-pressed="forms[i.id]?.candidate === c.url" @click="choose(i, c)">
                <img v-if="c.image" :src="c.image" alt="" loading="lazy" referrerpolicy="no-referrer" /><span v-else class="none">{{ t("identify.noPicture") }}</span>
                <span class="title">{{ c.title }}</span>
                <span class="small muted">{{ c.creator ?? t("identify.noCreator") }}</span>
              </button>
              <a class="small" :href="c.url" target="_blank" rel="noopener noreferrer">{{ c.site }} ↗</a>
            </div>
          </div>
          <p v-else class="small muted">{{ t("identify.noCandidate") }}</p>
          <form class="file" @submit.prevent="accept(i)">
            <label class="small wide">{{ t("identify.name") }}<br /><input v-model="forms[i.id]!.name" required /></label>
            <label class="small">{{ t("identify.creator") }}<br /><input v-model="forms[i.id]!.creator" required /></label>
            <label class="small">{{ t("identify.license") }}<br /><input v-model="forms[i.id]!.license" /></label>
            <label class="small">{{ t("identify.collection") }}<br /><input v-model="forms[i.id]!.collection" /></label>
            <button class="primary" :disabled="busy === i.id">{{ busy === i.id ? "…" : t("identify.file") }}</button>
            <button v-if="status !== 'skipped'" type="button" :disabled="busy === i.id" @click="skip(i)">{{ t("identify.skip") }}</button>
          </form>
          <form class="again" @submit.prevent="searchAgain(i)">
            <input v-model="forms[i.id]!.query" :aria-label="t('identify.query')" />
            <button class="ghost small" :disabled="busy === i.id || !ready">{{ t("identify.again") }}</button>
          </form>
        </div>
      </article>
      <p v-if="!data.items.length" class="panel muted">{{ t(data.mode === "off" ? "identify.emptyOff" : "identify.empty") }}</p>
      <p v-if="total > data.items.length && data.items.length" style="text-align: center"><button @click="load(true)">{{ t("index.more", { shown: data.items.length, total }) }}</button></p>

      <details v-if="data.moves.length" class="panel">
        <summary><strong>{{ t("identify.moves") }}</strong></summary>
        <div v-for="m in data.moves" :key="m.id" class="move small">
          <span><NuxtLink :to="`/models/${m.model_id}`">{{ m.name_after }}</NuxtLink> <span class="muted">{{ m.by === "robot" ? t("identify.byRobot") : t("identify.byYou") }}</span><br /><span class="muted path">{{ short(m.from_path) }} → {{ short(m.to_path) }}</span></span>
          <span v-if="m.undone_at" class="muted">{{ t("identify.undone") }}</span>
          <button v-else class="small" :disabled="busy === `undo${m.id}`" @click="undo(m)">{{ t("identify.undo") }}</button>
        </div>
      </details>
    </template>
  </main>
</template>

<style scoped>
.lead { font-size: 1.05rem; margin: 0 0 0.8rem; }
.modes, .tabs { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-bottom: 0.5rem; }
.tabs { margin: 1.2rem 0 0.7rem; }
.modes button, .tabs button { color: var(--muted); }
.modes button[aria-pressed="true"], .tabs button[aria-pressed="true"] { background: var(--accent-soft); color: var(--text); border-color: transparent; font-weight: 600; }
summary { cursor: pointer; }
.source { display: flex; flex-wrap: wrap; gap: 0.6rem 0.8rem; align-items: end; padding: 0.8rem 0; border-bottom: 1px solid var(--border); }
.source:last-child { border: 0; padding-bottom: 0; }
.what { flex: 1 1 18rem; }
.result { flex-basis: 100%; margin: 0; }
.item { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 1.2rem; }
.mine { display: flex; flex-direction: column; gap: 0.35rem; overflow-wrap: anywhere; }
.mine :deep(.picture) { border-radius: var(--r-l); }
.path { overflow-wrap: anywhere; }
.candidates { display: grid; grid-template-columns: repeat(auto-fill, minmax(135px, 1fr)); gap: 0.7rem; margin-bottom: 0.9rem; }
.candidate { display: flex; flex-direction: column; gap: 0.25rem; min-width: 0; }
.candidate button { display: flex; flex-direction: column; gap: 0.25rem; align-items: stretch; text-align: left; padding: 0.4rem; height: 100%; white-space: normal; overflow-wrap: anywhere; }
.candidate.on button { outline: 2px solid var(--accent); background: var(--accent-soft); }
.candidate img, .none { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: var(--r-m); background: var(--panel-2); }
.none { display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: 0.8rem; text-align: center; }
.title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 0.88rem; }
.file { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: end; }
.file label { flex: 1 1 9rem; min-width: 0; }
.file .wide { flex-basis: 15rem; }
.file input { width: 100%; }
.again { display: flex; gap: 0.4rem; margin-top: 0.6rem; }
.again input { flex: 1; min-width: 0; }
.move { display: flex; justify-content: space-between; gap: 1rem; align-items: center; padding: 0.5rem 0; border-bottom: 1px solid var(--border); }
@media (max-width: 720px) { .item { grid-template-columns: minmax(0, 1fr); } .mine :deep(.picture) { max-width: 220px; } }
</style>
