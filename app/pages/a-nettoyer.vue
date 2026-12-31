<script setup lang="ts">
interface Row { id: number; name: string; license: string | null; creator: string | null; collection: string | null; path: string; total_size: number }
interface Cleanup {
  duplicates: Array<{ key: string; size: number; models: Row[] }>
  creators: Array<{ value: string; models: Row[] }>
  unknown_creators: number
  licenses: Array<{ license: string; suggestion: string | null; reason: "alias" | "close" | "counter"; models: Row[] }>
  without_license: number
  supports: Array<{ id: number; name: string; license: string | null; creator: string | null; path: string; files: number; bytes: number; left: number }>
  archives: Row[]
  aside: Array<{ name: string; files: number | null; bytes: number | null }>
  disk: { free: number; total: number } | null
  busy: Array<{ id: number; kind: string; payload_json: string; status: string }>
  failed: Array<{ id: number; kind: string; payload_json: string; note: string | null }>
}
const SHOWN = 30
const { t } = useI18n()
const data = ref<Cleanup | null>(null)
const error = ref("")
const message = ref("")
const busy = ref("")
const tab = ref<"creators" | "licenses" | "duplicates" | "supports" | "archives" | "aside">("creators")
const limit = ref(SHOWN)
const excluded = ref<Set<number>>(new Set()) // unticked creator suggestions
const targets = reactive<Record<string, string>>({}) // license → replacement typed by the user
watch(tab, () => { limit.value = SHOWN })

async function load() {
  try {
    const fresh = await $fetch<Cleanup>("/api/cleanup")
    for (const l of fresh.licenses) targets[l.license] ??= l.suggestion ?? ""
    data.value = fresh
  } catch (err: any) {
    error.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  }
}
onMounted(load)

// Work given to the robot: the page follows it to its end.
const { refresh: refreshMenu } = useOverview()
let follow: ReturnType<typeof setTimeout> | undefined
watch(() => data.value?.busy.length, (n) => {
  clearTimeout(follow)
  const again = async () => { await load(); refreshMenu(); if (data.value?.busy.length) follow = setTimeout(again, 4000) }
  if (n) follow = setTimeout(again, 4000)
})
onBeforeUnmount(() => clearTimeout(follow))
const asked = (kind: string) => (data.value?.busy ?? []).filter((c) => c.kind === kind).map((c) => JSON.parse(c.payload_json))
const opening = computed(() => new Set(asked("open").map((p) => p.id)))
const leaving = computed(() => new Set(asked("supports").flatMap((p) => p.ids)))
const emptying = computed(() => new Set(asked("empty").map((p) => p.folder)))
const why = (id: number) => { const c = data.value?.failed.find((f) => f.kind === "open" && JSON.parse(f.payload_json).id === id); return c ? t(`chore.why.${({ password: "password", archive: "archive", "disk full": "full" } as Record<string, string>)[c.note ?? ""] ?? "other"}`) : "" }
async function chore(body: Record<string, unknown>, question: string) {
  if (!confirm(question)) return
  message.value = ""
  try { await $fetch("/api/cleanup/chore", { method: "POST", body }); await load(); refreshMenu() } catch (err: any) { message.value = t("common.failed", { msg: err.statusMessage ?? err.message }) }
}
const spare = computed(() => data.value?.supports.filter((m) => !leaving.value.has(m.id)) ?? [])
const toOpen = computed(() => data.value?.archives.filter((m) => !opening.value.has(m.id)) ?? [])
const openSupports = (list: Cleanup["supports"]) => chore({ kind: "supports", ids: list.map((m) => m.id) }, t("cleanup.supportsConfirm", { n: list.reduce((n, m) => n + m.files, 0), size: gb(list.reduce((n, m) => n + m.bytes, 0)) }))
const openArchives = (list: Row[]) => chore({ kind: "open", ids: list.map((m) => m.id) }, t("cleanup.archivesConfirm", { n: list.length }))
/** What each folder holds, in words. */
const folderKind = (name: string) => t(`aside.${name.startsWith("_presup") ? "supports" : name === "_doublons" ? "copies" : "rest"}`)

const gb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} ${t("unit.gb")}` : `${n ? Math.max(1, Math.round(n / 1e6)) : 0} ${t("unit.mb")}`)
const kept = (models: Row[]) => models.filter((m) => !excluded.value.has(m.id))
function exclude(id: number) {
  const s = new Set(excluded.value)
  if (!s.delete(id)) s.add(id)
  excluded.value = s
}

async function fix(key: string, models: Row[], patch: Record<string, string>) {
  const value = Object.values(patch)[0]!
  if (!models.length || !value.trim() || !confirm(t("cleanup.confirm", { value, n: models.length }))) return
  busy.value = key
  message.value = ""
  try {
    const res = await $fetch<{ updated: number; failed: unknown[] }>("/api/models/bulk", { method: "POST", body: { ids: models.map((m) => m.id), patch } })
    message.value = t(res.failed.length ? "bulk.partial" : "bulk.done", { n: res.updated, failed: res.failed.length })
    await load()
  } catch (err: any) {
    message.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    busy.value = ""
  }
}
async function ignore(kind: "duplicate" | "license", key: string) {
  busy.value = key
  try {
    await $fetch("/api/cleanup/ignore", { method: "POST", body: { kind, key } })
    await load()
  } catch (err: any) {
    message.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    busy.value = ""
  }
}
const suggested = computed(() => data.value?.creators.reduce((n, c) => n + c.models.length, 0) ?? 0)
const freed = computed(() => gb(data.value?.duplicates.reduce((n, d) => n + d.size, 0) ?? 0))
</script>

<template>
  <main>
    <h1>{{ t("nav.cleanup") }}</h1>
    <p class="small muted">{{ t("cleanup.hint") }}</p>
    <p v-if="error" class="badge bad">{{ error }}</p>
    <p v-else-if="!data">{{ t("common.loading") }}</p>
    <template v-else>
      <div class="seg tabs" role="group" :aria-label="t('nav.cleanup')">
        <button :aria-pressed="tab === 'creators'" @click="tab = 'creators'">{{ t("cleanup.creators", { n: suggested }) }}</button>
        <button :aria-pressed="tab === 'licenses'" @click="tab = 'licenses'">{{ t("cleanup.licenses", { n: data.licenses.length }) }}</button>
        <button :aria-pressed="tab === 'duplicates'" @click="tab = 'duplicates'">{{ t("cleanup.duplicates", { n: data.duplicates.length }) }}</button>
        <button :aria-pressed="tab === 'supports'" @click="tab = 'supports'">{{ t("cleanup.supports", { n: data.supports.length }) }}</button>
        <button :aria-pressed="tab === 'archives'" @click="tab = 'archives'">{{ t("cleanup.archives", { n: data.archives.length }) }}</button>
        <button :aria-pressed="tab === 'aside'" @click="tab = 'aside'">{{ t("cleanup.aside", { n: data.aside.length }) }}</button>
      </div>
      <p v-if="message" class="panel small" role="status">{{ message }}</p>

      <section v-if="tab === 'creators'">
        <p class="small muted">
          {{ t("cleanup.creatorsHint") }}
          <NuxtLink :to="{ path: '/', query: { creator: 'Inconnu', nsfw: 'show' } }">{{ t("cleanup.unknownCreators", { n: data.unknown_creators }) }}</NuxtLink>
        </p>
        <div v-for="c in data.creators.slice(0, limit)" :key="c.value" class="panel">
          <div class="line">
            <strong>{{ c.value }}</strong>
            <button class="primary small" :disabled="!!busy || !kept(c.models).length" @click="fix(c.value, kept(c.models), { creator: c.value })">
              {{ busy === c.value ? "…" : t("cleanup.applyTo", { n: kept(c.models).length }) }}
            </button>
          </div>
          <details>
            <summary class="small muted">{{ t("common.models", { n: c.models.length }) }}</summary>
            <label v-for="m in c.models" :key="m.id" class="pick small">
              <input type="checkbox" :checked="!excluded.has(m.id)" @change="exclude(m.id)" />
              <span>{{ m.name }} <span class="muted">— {{ m.collection }}</span></span>
            </label>
          </details>
        </div>
        <p v-if="!data.creators.length" class="panel muted">{{ t("cleanup.nothing") }}</p>
      </section>

      <section v-else-if="tab === 'licenses'">
        <p class="small muted">
          {{ t("cleanup.licensesHint") }}
          <NuxtLink :to="{ path: '/', query: { license: '__none__', nsfw: 'show' } }">{{ t("cleanup.withoutLicense", { n: data.without_license }) }}</NuxtLink>
        </p>
        <form v-for="l in data.licenses.slice(0, limit)" :key="l.license" class="panel" @submit.prevent="fix(l.license, l.models, { license: targets[l.license] ?? '' })">
          <div class="line">
            <span><strong>{{ l.license }}</strong> <span class="badge warn">{{ t(`cleanup.reason.${l.reason}`) }}</span></span>
            <span class="line">
              → <input v-model="targets[l.license]" :aria-label="t('model.placeholderLicense')" :placeholder="t('model.placeholderLicense')" />
              <button class="primary small" :disabled="!!busy || !targets[l.license]?.trim()">{{ busy === l.license ? "…" : t("cleanup.applyTo", { n: l.models.length }) }}</button>
              <button type="button" class="small" :disabled="!!busy" @click="ignore('license', l.license)">{{ t("cleanup.fine") }}</button>
            </span>
          </div>
          <p class="small muted" style="margin: 0.5rem 0 0">{{ l.models.slice(0, 5).map((m) => m.name).join(" · ") }}<template v-if="l.models.length > 5"> …</template></p>
        </form>
        <p v-if="!data.licenses.length" class="panel muted">{{ t("cleanup.nothing") }}</p>
      </section>

      <section v-else-if="tab === 'supports'">
        <p class="small muted">{{ t("cleanup.supportsHint") }}</p>
        <p v-if="spare.length"><button class="primary" @click="openSupports(spare)">{{ t("cleanup.supportsAll", { n: spare.length, size: gb(spare.reduce((n, m) => n + m.bytes, 0)) }) }}</button></p>
        <div v-for="m in data.supports.slice(0, limit)" :key="m.id" class="panel line">
          <span class="who"><NuxtLink :to="`/models/${m.id}`">{{ m.name }}</NuxtLink><br /><span class="small muted">{{ t("cleanup.supportsOne", { n: m.files, size: gb(m.bytes), left: m.left }) }}</span></span>
          <button class="small" :disabled="leaving.has(m.id)" @click="openSupports([m])">{{ leaving.has(m.id) ? t("chore.asked") : t("cleanup.supportsOut") }}</button>
        </div>
        <p v-if="!data.supports.length" class="panel muted">{{ t("cleanup.nothing") }}</p>
      </section>

      <section v-else-if="tab === 'archives'">
        <p class="small muted">{{ t("cleanup.archivesHint") }}</p>
        <p v-if="toOpen.length > 1"><button class="primary" @click="openArchives(toOpen)">{{ t("cleanup.archivesAll", { n: toOpen.length }) }}</button></p>
        <div v-for="m in data.archives.slice(0, limit)" :key="m.id" class="panel line">
          <span class="who"><NuxtLink :to="`/models/${m.id}`">{{ m.name }}</NuxtLink><br /><span class="small muted">{{ [m.license, gb(m.total_size)].filter(Boolean).join(", ") }}</span> <span v-if="why(m.id) && !opening.has(m.id)" class="badge bad">{{ why(m.id) }}</span></span>
          <button class="small" :disabled="opening.has(m.id)" @click="openArchives([m])">{{ opening.has(m.id) ? t("chore.asked") : t("cleanup.archivesOpen") }}</button>
        </div>
        <p v-if="!data.archives.length" class="panel muted">{{ t("cleanup.nothing") }}</p>
      </section>

      <section v-else-if="tab === 'aside'">
        <p class="small muted">{{ t("cleanup.asideHint") }}</p>
        <div v-if="data.disk" class="panel">
          <div class="line"><strong>{{ t("cleanup.free", { free: gb(data.disk.free), total: gb(data.disk.total) }) }}</strong><span class="num muted">{{ Math.round(100 - 100 * data.disk.free / data.disk.total) }} %</span></div>
          <progress class="disk" :value="data.disk.total - data.disk.free" :max="data.disk.total" :class="{ low: data.disk.free / data.disk.total < 0.05 }" />
        </div>
        <div v-for="f in data.aside" :key="f.name" class="panel line">
          <span class="who"><strong>{{ folderKind(f.name) }}</strong><br /><span class="small muted">{{ f.name }}, {{ f.files === null ? t("cleanup.weighing") : t("cleanup.asideSize", { n: f.files.toLocaleString(), size: gb(f.bytes ?? 0) }) }}</span></span>
          <button class="small danger" :disabled="emptying.has(f.name) || f.files === null" @click="chore({ kind: 'empty', folder: f.name, confirm: f.name }, t('cleanup.emptyConfirm', { name: f.name, n: (f.files ?? 0).toLocaleString(), size: gb(f.bytes ?? 0) }))">{{ emptying.has(f.name) ? t("cleanup.emptying") : t("cleanup.empty") }}</button>
        </div>
        <p v-if="!data.aside.length" class="panel muted">{{ t("cleanup.asideNothing") }}</p>
      </section>

      <section v-else>
        <p class="small muted">{{ t("cleanup.duplicatesHint", { size: freed }) }}</p>
        <div v-for="d in data.duplicates.slice(0, limit)" :key="d.key" class="panel">
          <div class="line">
            <strong>{{ t("cleanup.copies", { n: d.models.length, size: gb(d.size) }) }}</strong>
            <button class="small" :disabled="!!busy" @click="ignore('duplicate', d.key)">{{ t("cleanup.notDuplicate") }}</button>
          </div>
          <p v-for="m in d.models" :key="m.id" class="small" style="margin: 0.4rem 0 0; overflow-wrap: anywhere">
            <NuxtLink :to="`/models/${m.id}`">{{ m.name }}</NuxtLink><br /><span class="muted">{{ m.path }}</span>
          </p>
        </div>
        <p v-if="!data.duplicates.length" class="panel muted">{{ t("cleanup.nothing") }}</p>
      </section>
      <p v-if="data[tab].length > limit" style="text-align: center">
        <button @click="limit += SHOWN">{{ t("index.more", { shown: limit, total: data[tab].length }) }}</button>
      </p>
    </template>
  </main>
</template>

<style scoped>
.tabs { margin-bottom: 0.9rem; flex-wrap: wrap; }
.line { display: flex; gap: 0.6rem; align-items: center; justify-content: space-between; flex-wrap: wrap; }
.pick { display: flex; gap: 0.5rem; padding: 0.25rem 0; }
summary { cursor: pointer; margin-top: 0.4rem; }
.panel.line { margin-bottom: 0.6rem; }
.who { min-width: 0; flex: 1 1 14rem; overflow-wrap: anywhere; }
.danger { color: var(--bad); }
.disk { width: 100%; height: 8px; margin-top: 0.7rem; border: 0; border-radius: 99px; overflow: hidden; background: var(--panel-2); accent-color: var(--accent); }
.disk::-webkit-progress-bar { background: var(--panel-2); }
.disk::-webkit-progress-value { background: var(--accent); }
.disk::-moz-progress-bar { background: var(--accent); }
.disk.low { accent-color: var(--bad); }
.disk.low::-webkit-progress-value { background: var(--bad); }
.disk.low::-moz-progress-bar { background: var(--bad); }
</style>
