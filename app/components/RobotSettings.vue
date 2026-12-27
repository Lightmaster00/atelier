<script setup lang="ts">
/** How the identification robot works, and where it looks. */
interface Source { id: string; label: string; ready: boolean; used: number; per_day: number; error: string | null; paused: boolean; fields: Array<{ key: string; secret: boolean; set: boolean; value: string }> }
type Mode = "off" | "propose" | "auto"
const { t } = useI18n()
const data = ref<{ mode: Mode; sources: Source[] } | null>(null)
const keys = reactive<Record<string, string>>({})
const results = reactive<Record<string, string>>({})
const busy = ref<string | null>(null)
const message = ref("")
const failure = (err: any) => t("common.failed", { msg: err.statusMessage ?? err.message })
const ready = computed(() => data.value?.sources.filter((s) => s.ready).length ?? 0)
const HELP: Record<string, string> = { cults: "https://cults3d.com/en/api", myminifactory: "https://www.myminifactory.com/pages/for-developers", thingiverse: "https://www.thingiverse.com/developers", searxng: "https://docs.searxng.org/" }
const sourceError = (e: string) => (e === "refused" || /HTTP 40[13]/.test(e) ? t("identify.errRefused") : e === "json-disabled" ? t("identify.errJson") : t("identify.errOther", { msg: e }))

async function load() {
  try {
    const page = await $fetch<{ mode: Mode; sources: Source[] }>("/api/identify")
    for (const f of page.sources.flatMap((s) => s.fields)) keys[f.key] ??= f.value
    data.value = page
  } catch (err: any) { message.value = failure(err) }
}
onMounted(load)
async function setMode(mode: Mode) {
  try { await $fetch("/api/identify/settings", { method: "PUT", body: { mode } }); await load() } catch (err: any) { message.value = failure(err) }
}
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
</script>

<template>
  <div v-if="data">
    <span class="seg" role="group" :aria-label="t('identify.mode')">
      <button v-for="m in (['off', 'propose', 'auto'] as const)" :key="m" :aria-pressed="data.mode === m" @click="setMode(m)">{{ t(`identify.mode.${m}`) }}</button>
    </span>
    <p class="small muted">{{ t(`identify.modeHint.${data.mode}`) }} <template v-if="data.mode !== 'off' && !ready">{{ t("identify.noSource") }}</template></p>
    <p v-if="message" class="small bad" role="status">{{ message }}</p>
    <form v-for="s in data.sources" :key="s.id" class="source" @submit.prevent="saveSource(s)">
      <div class="what">
        <strong>{{ s.label }}</strong>
        <span v-if="s.ready" class="badge" :class="s.paused ? 'warn' : 'ok'">{{ s.paused ? t("identify.paused") : t("identify.used", { n: s.used, max: s.per_day }) }}</span>
        <p class="small muted">{{ t(`identify.about.${s.id}`) }} <a :href="HELP[s.id]" target="_blank" rel="noopener noreferrer">{{ t("identify.howTo") }}</a></p>
      </div>
      <div class="fields">
        <input v-for="f in s.fields" :key="f.key" v-model="keys[f.key]" :type="f.secret ? 'password' : 'text'" :aria-label="t(`identify.field.${f.key}`)" :placeholder="f.secret && f.set ? '••••••••' : t(`identify.field.${f.key}`)" autocomplete="off" spellcheck="false" />
        <button :disabled="busy === s.id">{{ busy === s.id ? "…" : t("identify.saveTest") }}</button>
        <button v-if="s.fields.some((f) => f.set)" type="button" class="ghost" @click="removeKeys(s)">{{ t("common.delete") }}</button>
        <p v-if="results[s.id] || (s.paused && s.error)" class="small result" role="status">{{ results[s.id] || sourceError(s.error!) }}</p>
      </div>
    </form>
  </div>
  <p v-else class="muted">{{ message || t("common.loading") }}</p>
</template>

<style scoped>
.source { padding: 1rem 0 0; margin-top: 1rem; border-top: 1px solid var(--border); }
.what p { margin: 0.15rem 0 0.6rem; }
.fields { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.fields input { flex: 1 1 10rem; min-width: 0; }
.result { flex-basis: 100%; margin: 0; }
</style>
