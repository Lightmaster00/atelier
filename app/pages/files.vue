<script setup lang="ts">
import type { DropRow } from "~/composables/useDrops"

const { t } = useI18n()
const { nobody } = useLibraryNames()
const { state, load, addTransfer, addFiles, unstage, separate, send, sendAgain, giveUp } = useDrops()

const facets = ref<{ licenses: Array<{ value: string }>; creators: Array<{ value: string }> } | null>(null)
const verifyList = ref<Array<Record<string, any>>>([])
const orphans = ref<Array<{ id: number; path: string }>>([])
const message = ref("")
const over = ref(false)
const failure = (err: any) => t("common.failed", { msg: err.statusMessage ?? err.message })

async function loadRest() {
  verifyList.value = await $fetch<any[]>("/api/models", { params: { limit: 200, verify: 1 } }).catch(() => [])
  orphans.value = await $fetch<any[]>("/api/queue/orphans").catch(() => [])
}
onMounted(async () => {
  load(); loadRest()
  facets.value = await $fetch<any>("/api/facets").catch(() => null)
})
function dropped(e: DragEvent) { over.value = false; if (e.dataTransfer) addTransfer(e.dataTransfer) }
function chosen(e: Event) { const input = e.target as HTMLInputElement; if (input.files) addFiles(input.files); input.value = "" }

const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} ${t("unit.gb")}` : `${Math.max(1, Math.round(n / 1e6))} ${t("unit.mb")}`)
const ready = computed(() => state.staged.filter((s) => s.meshes).length)
const attention = computed(() => state.rows.filter((r) => r.status === "duplicate" || r.status === "failed"))
const active = computed(() => state.rows.filter((r) => r.status === "waiting" || r.status === "working"))
const done = computed(() => state.rows.filter((r) => r.status === "done"))
function reason(r: DropRow) {
  if (r.status === "duplicate") return t("drop.duplicate")
  const key = `drop.why.${r.note}`, s = t(key)
  return s === key ? t("common.failed", { msg: r.note ?? "?" }) : s
}
function several(r: DropRow): string {
  try { const n = JSON.parse(r.note ?? ""); return t(n.known ? "drop.severalKnown" : "drop.several", n) } catch { return r.name }
}
async function act(r: DropRow, action: "retry" | "force" | "forget") {
  try {
    if (action === "forget") await $fetch(`/api/drops/${r.id}`, { method: "DELETE" })
    else await $fetch(`/api/drops/${r.id}/retry`, { method: "POST", body: { force: action === "force" } })
  } catch (err: any) { message.value = failure(err) }
  await load()
}

async function removeOrphan(o: { id: number; path: string }) {
  if (!confirm(t("queues.orphanConfirm", { path: o.path }))) return
  await $fetch(`/api/queue/orphans/${o.id}`, { method: "DELETE" }).catch((err) => { message.value = failure(err) })
  await loadRest()
}
async function verify(m: Record<string, any>, accept: boolean) {
  const license = accept ? prompt(t("queues.licensePrompt"), (m.verify_suggestion ?? "").replace(/\s*\(\d+\s*%\)$/, "")) : null
  if (accept && license == null) return
  try {
    await $fetch(`/api/models/${m.id}/verify`, { method: "POST", body: accept ? { action: "accept", license } : { action: "dismiss" } })
    message.value = accept ? t("queues.verifyLocked", { license: license!, name: m.name }) : t("queues.verifyDismissed", { name: m.name })
  } catch (err: any) { message.value = failure(err) }
  await loadRest()
}
</script>

<template>
  <main>
    <h1>{{ t("drop.title") }}</h1>
    <p v-if="message" class="panel small" role="status">{{ message }}</p>

    <section class="zone" :class="{ over, small: state.staged.length }" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent.stop="dropped">
      <AppIcon name="add" :size="30" />
      <strong>{{ t("drop.here") }}</strong>
      <p>{{ t("drop.accepts") }}</p>
      <div class="pick">
        <label class="btn">{{ t("drop.pickFiles") }}<input type="file" multiple class="sr" @change="chosen" /></label>
        <label class="btn">{{ t("drop.pickFolder") }}<input type="file" webkitdirectory class="sr" @change="chosen" /></label>
      </div>
    </section>

    <form v-if="state.staged.length" class="panel" @submit.prevent="send">
      <div v-for="s in state.staged" :key="s.key" class="staged">
        <label class="grow"><span class="sr">{{ t("identify.name") }}</span><input v-model="s.name" required /></label>
        <span class="small muted num">{{ t("common.files", { n: s.files.length }) }}, {{ size(s.size) }}</span>
        <span v-if="!s.meshes" class="badge bad">{{ t("drop.why.empty") }}</span>
        <label v-else-if="s.kind === 'archive' || s.subfolders > 1" class="small check"><input v-model="s.split" type="checkbox" />{{ t("drop.split") }}</label>
        <button v-else-if="s.kind === 'files' && s.meshes > 1" type="button" class="ghost small" @click="separate(s)">{{ t("drop.separate") }}</button>
        <button type="button" class="ghost" :aria-label="t('drop.remove', { name: s.name })" @click="unstage(s.key)"><AppIcon name="close" :size="15" /></button>
      </div>
      <div class="common">
        <label>{{ t("filter.license") }}<input v-model="state.license" list="drop-licenses" :placeholder="t('drop.guess')" /></label>
        <label>{{ t("filter.creator") }}<input v-model="state.creator" list="drop-creators" :placeholder="t('drop.guess')" /></label>
        <button class="primary" :disabled="!ready">{{ t("drop.send", { n: ready }) }}</button>
      </div>
      <datalist id="drop-licenses"><option v-for="f in facets?.licenses" :key="f.value" :value="f.value" /></datalist>
      <datalist id="drop-creators"><option v-for="f in facets?.creators" :key="f.value" :value="f.value" /></datalist>
    </form>

    <section v-if="state.sending.length || active.length" class="panel" aria-live="polite">
      <div v-for="s in state.sending" :key="`s${s.key}`" class="row">
        <strong class="grow">{{ s.name }}</strong>
        <template v-if="s.error">
          <span class="badge bad">{{ t("common.failed", { msg: s.error }) }}</span>
          <button class="small" @click="sendAgain(s)">{{ t("drop.retry") }}</button><button class="ghost small" @click="giveUp(s)">{{ t("common.cancel") }}</button>
        </template>
        <template v-else><progress :value="s.sent" :max="s.size || 1" :aria-label="t('drop.sending')" /><span class="small muted num">{{ Math.floor((100 * s.sent) / (s.size || 1)) }} %</span></template>
      </div>
      <div v-for="r in active" :key="r.id" class="row"><strong class="grow">{{ r.name }}</strong><span class="small muted">{{ t(r.status === "working" ? "drop.working" : "drop.waiting") }}</span></div>
    </section>

    <section v-if="attention.length">
      <h2>{{ t("drop.attention") }}</h2>
      <div class="panel">
        <div v-for="r in attention" :key="r.id" class="row">
          <div class="grow"><strong>{{ r.name }}</strong><br /><span class="small muted">{{ reason(r) }} <NuxtLink v-if="r.model_id" :to="`/models/${r.model_id}`">{{ r.model_name }}</NuxtLink></span></div>
          <button v-if="r.status === 'duplicate'" class="small" @click="act(r, 'force')">{{ t("drop.force") }}</button>
          <button v-else class="small" @click="act(r, 'retry')">{{ t("drop.retry") }}</button>
          <button class="ghost small" @click="act(r, 'forget')">{{ t(r.from_folder ? "drop.ignore" : "drop.discard") }}</button>
        </div>
      </div>
    </section>

    <section v-if="done.length">
      <h2>{{ t("drop.added") }}</h2>
      <div class="cards">
        <template v-for="r in done" :key="r.id">
          <NuxtLink v-if="r.model_id" class="card" :to="`/models/${r.model_id}`">
            <ModelPicture :cover="r.cover" :drawing="r.drawing" />
            <strong>{{ r.model_name }}</strong><span class="small muted">{{ [r.license, nobody(r.creator) ? null : r.creator].filter(Boolean).join(", ") || t("drop.toIdentify") }}</span>
          </NuxtLink>
          <NuxtLink v-else class="card" :to="{ path: '/', query: { view: 'all', sort: 'recent' } }"><ModelPicture /><strong>{{ r.name }}</strong><span class="small muted">{{ several(r) }}</span></NuxtLink>
        </template>
      </div>
    </section>

    <p v-if="state.loaded && state.arrivals" class="small muted">{{ t("drop.folder") }}</p>

    <details v-if="verifyList.length" class="panel" open>
      <summary><strong>{{ t("queues.verifyTitle", { n: verifyList.length }) }}</strong></summary>
      <p class="small muted">{{ t("queues.verifyHint") }}</p>
      <div v-for="m in verifyList" :key="m.id" class="row">
        <span class="grow"><NuxtLink :to="`/models/${m.id}`">{{ m.name }}</NuxtLink> <span v-if="m.verify_suggestion" class="badge warn">? {{ m.verify_suggestion }}</span></span>
        <button class="small" @click="verify(m, true)">{{ t("queues.acceptBtn") }}</button>
        <button class="ghost small" @click="verify(m, false)">{{ t("queues.dismissBtn") }}</button>
      </div>
    </details>
    <details v-if="orphans.length" class="panel">
      <summary><strong>{{ t("queues.orphansTitle", { n: orphans.length }) }}</strong></summary>
      <p class="small muted">{{ t("queues.orphanHint") }}</p>
      <div v-for="o in orphans" :key="o.id" class="row"><code class="small grow">{{ o.path }}</code><button class="danger small" @click="removeOrphan(o)">{{ t("queues.cleanBtn") }}</button></div>
    </details>
  </main>
</template>

<style scoped>
main { max-width: 1100px; }
.zone { display: grid; justify-items: center; align-content: center; gap: 0.35rem; min-height: 19rem; padding: 2rem 1.2rem; margin-bottom: 1.2rem; text-align: center; background: var(--panel); border: 2px dashed var(--border); border-radius: var(--r-l); color: var(--muted); }
.zone.small { min-height: 0; padding: 1.1rem; }
.zone.over { border-color: var(--accent); background: var(--accent-soft); }
.zone strong { color: var(--text); font-size: 1.25rem; letter-spacing: -0.02em; }
.zone p { margin: 0; max-width: 34rem; }
.pick { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.5rem; margin-top: 0.8rem; }
.btn { cursor: pointer; padding: 0.48rem 0.95rem; border: 1px solid var(--border); border-radius: var(--r-b); background: var(--panel); color: var(--text); }
.btn:hover { border-color: var(--muted); }
.btn:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.staged, .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.8rem; padding: 0.5rem 0; border-bottom: 1px solid var(--border); }
.row:last-child { border: 0; }
.grow { flex: 1 1 14rem; min-width: 0; overflow-wrap: anywhere; }
.staged input:not([type]) { width: 100%; }
.check { display: flex; gap: 0.4rem; align-items: center; }
.common { display: flex; flex-wrap: wrap; gap: 0.7rem; align-items: end; padding-top: 0.9rem; }
.common label { display: grid; gap: 0.2rem; flex: 1 1 11rem; font-size: 0.86rem; color: var(--muted); }
progress { width: min(16rem, 40vw); accent-color: var(--accent); }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 1.1rem 0.9rem; margin-bottom: 1.4rem; }
.card { display: flex; flex-direction: column; gap: 0.1rem; color: inherit; }
.card:hover { text-decoration: none; } .card:hover strong { color: var(--accent); }
.card .picture { border-radius: var(--r-m); background: var(--panel); margin-bottom: 0.35rem; }
.card strong { font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
summary { cursor: pointer; }
</style>
