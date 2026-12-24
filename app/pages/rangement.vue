<script setup lang="ts">
interface Change { id: number; model_id?: number; name?: string; from: string; to: string; files: Array<[string, string]>; more: number; status?: string; at?: string }
interface Page { mode: "off" | "auto"; left: number; kept: number; done: number; next: Change[]; moves: Change[]; more: boolean }

const { t } = useI18n()
const data = ref<Page | null>(null)
const message = ref("")
const busy = ref<number | null>(null)
const failure = (err: any) => t("common.failed", { msg: err.statusMessage ?? err.message })
let timer: ReturnType<typeof setTimeout> | undefined

async function load() {
  clearTimeout(timer)
  try { data.value = await $fetch<Page>("/api/organize") } catch (err: any) { message.value = failure(err) }
  // While it works, the page follows.
  if (data.value?.mode === "auto" && data.value.left) timer = setTimeout(load, 4000)
}
async function older() {
  const page = await $fetch<Page>("/api/organize", { query: { before: data.value!.moves.at(-1)!.id } })
  data.value = { ...data.value!, moves: [...data.value!.moves, ...page.moves], more: page.more }
}
onMounted(load)
onBeforeUnmount(() => clearTimeout(timer))
async function setMode(mode: Page["mode"]) {
  message.value = ""
  try { await $fetch("/api/organize", { method: "PUT", body: { mode } }) } catch (err: any) { message.value = failure(err) }
  await load()
}
async function undo(m: Change) {
  busy.value = m.id
  message.value = ""
  try { await $fetch(`/api/organize/undo/${m.id}`, { method: "POST" }); m.status = "undone" } catch (err: any) { message.value = failure(err) } finally { busy.value = null }
}
const steps = (p: string) => p.split("/").join(" / ")
</script>

<template>
  <main>
    <h1>{{ t("nav.organize") }}</h1>
    <p v-if="!data" class="muted">{{ message || t("common.loading") }}</p>
    <template v-else>
      <p class="lead">{{ t("organize.about") }}</p>
      <div class="seg" role="group" :aria-label="t('nav.organize')">
        <button v-for="m in (['off', 'auto'] as const)" :key="m" :aria-pressed="data.mode === m" @click="setMode(m)">{{ t(`organize.mode.${m}`) }}</button>
      </div>
      <p class="muted">
        <template v-if="data.mode === 'auto'">{{ data.left ? t("organize.working", { n: data.left.toLocaleString() }) : t("organize.idle") }}</template>
        <template v-else>{{ t("organize.offHint") }}</template>
        <template v-if="data.kept"> {{ t("organize.kept", { n: data.kept }) }}</template>
      </p>
      <p v-if="message" class="panel small" role="status">{{ message }}</p>

      <section v-if="data.next.length">
        <h2>{{ t("organize.next") }}</h2>
        <ul class="panel changes">
          <li v-for="c in data.next" :key="c.id"><div class="grow"><span v-if="c.from !== c.to" class="was">{{ steps(c.from) }}</span><strong>{{ steps(c.to) }}</strong><span v-for="[a, b] in c.files" :key="a" class="file"><s>{{ a }}</s> {{ b }}</span><span v-if="c.more" class="file">{{ t("organize.moreFiles", { n: c.more }) }}</span></div></li>
        </ul>
      </section>

      <section v-if="data.moves.length">
        <h2>{{ t("organize.last") }}</h2>
        <ul class="panel changes">
          <li v-for="c in data.moves" :key="c.id" :class="{ gone: c.status === 'undone' }">
            <div class="grow"><span v-if="c.from !== c.to" class="was">{{ steps(c.from) }}</span><NuxtLink :to="`/models/${c.model_id}`"><strong>{{ steps(c.to) }}</strong></NuxtLink><span v-for="[a, b] in c.files" :key="a" class="file"><s>{{ a }}</s> {{ b }}</span><span v-if="c.more" class="file">{{ t("organize.moreFiles", { n: c.more }) }}</span></div>
            <span v-if="c.status === 'undone'" class="small muted">{{ t("identify.undone") }}</span>
            <button v-else class="small" :disabled="busy === c.id" @click="undo(c)">{{ t("identify.undo") }}</button>
          </li>
        </ul>
        <p v-if="data.more"><button @click="older">{{ t("organize.older") }}</button></p>
      </section>
    </template>
  </main>
</template>

<style scoped>
main { max-width: 1100px; }
.lead { max-width: 46rem; margin: 0 0 1rem; }
.changes { list-style: none; margin: 0 0 1rem; }
.changes li { display: flex; gap: 1rem; align-items: center; padding: 0.7rem 0; border-bottom: 1px solid var(--border); }
.changes li:first-child { padding-top: 0; } .changes li:last-child { border: 0; padding-bottom: 0; }
.grow { flex: 1; min-width: 0; display: grid; gap: 0.1rem; overflow-wrap: anywhere; }
.was { color: var(--muted); font-size: 0.88rem; text-decoration: line-through; text-decoration-color: var(--border); }
.changes strong { font-weight: 600; }
.changes a { color: inherit; }
.file { font-size: 0.86rem; }
.file s { color: var(--muted); margin-right: 0.4rem; }
.gone { opacity: 0.6; }
</style>
