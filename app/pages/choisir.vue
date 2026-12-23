<script setup lang="ts">
interface Row { id: number; name: string; license: string | null; creator: string; cover_url: string | null; render_url: string | null }
interface Kept extends Row {
  type: string | null
  summary: { parts: number; measured: number; dims: number[] | null; largest_part: number[] | null
    printers: Array<{ id: number; name: string; technology: string; fits: boolean; max_scale: number; amount: number; unit: string; cost: number | null; enough: boolean | null }> }
}
type Facet = { value: string; count: number }
const PAGE = 24
const { t, tType } = useI18n()
const shortlist = useShortlist()

const step = ref<"browse" | "compare">("browse")
const filters = reactive({ q: "", license: "", type: "", printed: true })
const facets = ref<{ licenses: Facet[]; types: Facet[] } | null>(null)
const seed = ref(1)
const models = ref<Row[]>([])
const total = ref(0)
const loading = ref(false)
const message = ref("")
let request = 0

async function browse(more = false) {
  const mine = ++request
  loading.value = true
  try {
    const params: Record<string, string | number> = { sort: "random", seed: seed.value, meshes: 1, nsfw: "hide", limit: PAGE, offset: more ? models.value.length : 0 }
    for (const k of ["q", "license", "type"] as const) if (filters[k]) params[k] = filters[k]
    if (filters.printed) params.printed = "no"
    const res = await $fetch.raw<Row[]>("/api/models", { params })
    if (mine !== request) return
    models.value = more ? [...models.value, ...(res._data ?? [])] : res._data ?? []
    total.value = Number(res.headers.get("x-total-count") ?? 0)
  } catch (err: any) {
    message.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    if (mine === request) loading.value = false
  }
}
function shuffle() {
  seed.value = Math.floor(Math.random() * 1_000_000) + 1
  browse()
  scrollTo({ top: 0 })
}
let debounce: ReturnType<typeof setTimeout>
watch(filters, () => { clearTimeout(debounce); debounce = setTimeout(browse, 250) })
onBeforeUnmount(() => clearTimeout(debounce))

const kept = ref<Kept[]>([])
const loadingKept = ref(false)
async function compare() {
  step.value = "compare"
  loadingKept.value = true
  try { kept.value = await $fetch<Kept[]>("/api/shortlist") } finally { loadingKept.value = false }
}
async function drop(id: number) {
  await shortlist.toggle(id)
  kept.value = kept.value.filter((k) => k.id !== id)
}
async function queue(k: Kept) {
  try {
    await $fetch("/api/print-queue", { method: "POST", body: { model_id: k.id } })
    await drop(k.id)
    message.value = t("choose.queued", { name: k.name })
  } catch (err: any) {
    message.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  }
}
const size = (d: number[] | null) => (d ? d.map(Math.round).join(" × ") + " mm" : "—")
const printers = computed(() => kept.value.find((k) => k.summary.printers.length)?.summary.printers ?? [])
const fit = (k: Kept, id: number) => k.summary.printers.find((p) => p.id === id)

onMounted(async () => {
  shuffle()
  shortlist.load()
  facets.value = await $fetch<{ licenses: Facet[]; types: Facet[] }>("/api/facets").catch(() => null)
})
</script>

<template>
  <main>
    <div class="head">
      <h1>{{ step === "browse" ? t("choose.title") : t("choose.compareTitle") }}</h1>
      <button v-if="step === 'browse'" class="primary" :disabled="!shortlist.ids.value.length" @click="compare">{{ t("choose.compare", { n: shortlist.ids.value.length }) }}</button>
      <button v-else @click="step = 'browse'">{{ t("choose.back") }}</button>
    </div>
    <p v-if="message" class="panel" role="status">{{ message }}</p>

    <template v-if="step === 'browse'">
      <div class="filters">
        <input v-model="filters.q" type="search" :placeholder="t('choose.search')" :aria-label="t('choose.search')" />
        <select v-model="filters.license" :aria-label="t('filter.license')">
          <option value="">{{ t("index.allLicenses") }}</option>
          <option v-for="f in facets?.licenses" :key="f.value" :value="f.value">{{ f.value }} ({{ f.count }})</option>
        </select>
        <select v-model="filters.type" :aria-label="t('filter.type')">
          <option value="">{{ t("index.allTypes") }}</option>
          <option v-for="f in facets?.types" :key="f.value" :value="f.value">{{ tType(f.value) }} ({{ f.count }})</option>
        </select>
        <label class="small"><input v-model="filters.printed" type="checkbox" /> {{ t("choose.neverPrinted") }}</label>
        <button @click="shuffle">{{ t("choose.shuffle") }}</button>
      </div>
      <p v-if="!loading && !models.length" class="panel muted">{{ t("index.noMatch") }}</p>
      <div class="wall">
        <article v-for="m in models" :key="m.id" :class="{ kept: shortlist.has(m.id) }">
          <button class="pick" :aria-pressed="shortlist.has(m.id)" :aria-label="t('choose.keep', { name: m.name })" @click="shortlist.toggle(m.id)">
            <ModelPicture :cover="m.cover_url" :drawing="m.render_url" />
            <span class="heart"><AppIcon name="heart" :filled="shortlist.has(m.id)" :size="22" /></span>
          </button>
          <NuxtLink :to="`/models/${m.id}`"><strong>{{ m.name }}</strong></NuxtLink>
          <span class="small muted">{{ [m.license, m.creator].filter(Boolean).join(", ") }}</span>
        </article>
      </div>
      <p v-if="models.length < total" style="text-align: center"><button :disabled="loading" @click="browse(true)">{{ t("index.more", { shown: models.length, total }) }}</button></p>
    </template>

    <template v-else>
      <p v-if="loadingKept" class="muted">{{ t("common.loading") }}</p>
      <p v-else-if="!kept.length" class="panel muted">{{ t("choose.empty") }}</p>
      <div v-else class="table">
        <table>
          <tbody>
            <tr class="heads"><th></th><td v-for="k in kept" :key="k.id">
              <NuxtLink :to="`/models/${k.id}`"><ModelPicture :cover="k.cover_url" :drawing="k.render_url" /><strong>{{ k.name }}</strong></NuxtLink>
              <span class="small muted">{{ [k.license, k.creator].filter(Boolean).join(", ") }}</span>
            </td></tr>
            <tr><th>{{ t("summary.height") }}</th><td v-for="k in kept" :key="k.id">{{ k.summary.dims ? `${Math.round(k.summary.dims[2]!)} mm` : "—" }}</td></tr>
            <tr><th>{{ t("summary.parts") }}</th><td v-for="k in kept" :key="k.id">{{ k.summary.parts }}<span v-if="k.summary.measured < k.summary.parts" class="small muted"> {{ t("choose.measuring", { n: k.summary.measured }) }}</span></td></tr>
            <tr><th>{{ t("summary.largest") }}</th><td v-for="k in kept" :key="k.id">{{ size(k.summary.largest_part) }}</td></tr>
            <tr v-for="p in printers" :key="p.id">
              <th>{{ p.name }}</th>
              <td v-for="k in kept" :key="k.id">
                <template v-if="fit(k, p.id)">
                  <span class="badge" :class="fit(k, p.id)!.fits ? 'ok' : 'bad'">{{ fit(k, p.id)!.fits ? t("summary.fits") : t("summary.tooBig", { pct: Math.floor(fit(k, p.id)!.max_scale * 100) }) }}</span>
                  <div>~{{ fit(k, p.id)!.amount }} {{ fit(k, p.id)!.unit }}<template v-if="fit(k, p.id)!.cost != null"> · {{ fit(k, p.id)!.cost!.toFixed(2) }} €</template></div>
                  <div v-if="fit(k, p.id)!.enough === false" class="small bad">{{ t("estimate.stockWarning") }}</div>
                </template>
                <template v-else>—</template>
              </td>
            </tr>
            <tr><th></th><td v-for="k in kept" :key="k.id" class="acts">
              <button class="primary" @click="queue(k)">{{ t("choose.print") }}</button>
              <button class="ghost" @click="drop(k.id)">{{ t("choose.drop") }}</button>
            </td></tr>
          </tbody>
        </table>
      </div>
      <p v-if="kept.length" class="small muted">{{ t("summary.solid") }}<template v-if="!printers.length"> <NuxtLink to="/imprimantes">{{ t("choose.addPrinter") }}</NuxtLink></template></p>
    </template>
  </main>
</template>

<style scoped>
.head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: 0.8rem; }
.head h1 { margin: 0; }
.filters { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: center; margin-bottom: 1.2rem; }
.filters input[type="search"] { flex: 1; min-width: 180px; }
.filters select { max-width: 200px; }
.wall { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 1.6rem 1.2rem; }
.wall article { display: flex; flex-direction: column; min-width: 0; }
.wall a { color: var(--text); margin-top: 0.5rem; overflow-wrap: anywhere; }
.pick { position: relative; padding: 0; border: 2px solid transparent; border-radius: var(--r-l); overflow: hidden; background: none; }
.kept .pick { border-color: var(--accent); }
.pick .picture { background: var(--panel); }
.heart { position: absolute; right: 0.6rem; bottom: 0.6rem; width: 2.6rem; height: 2.6rem; display: grid; place-items: center; background: var(--panel); color: var(--accent); border-radius: var(--r-m); }
.table { overflow-x: auto; }
.table td, .table th { vertical-align: top; min-width: 200px; max-width: 260px; }
.table th { min-width: 130px; position: sticky; left: 0; background: var(--bg); z-index: 1; }
.heads a { display: grid; gap: 0.5rem; color: var(--text); }
.heads .picture { border-radius: var(--r-l); }
.bad { color: var(--bad); }
.acts button { margin: 0 0.4rem 0.4rem 0; }
@media (max-width: 820px) { .wall { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem 0.7rem; } .table td { min-width: 160px; } .table th { min-width: 95px; } }
</style>
