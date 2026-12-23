<script setup lang="ts">
interface TidyRow { id: number; source_path: string; proposed: Record<string, string>; confidence: string; status: string; note: string | null; created_at: string }

const { t, tConfidence } = useI18n()

const queue = ref<TidyRow[]>([])
const verifyList = ref<Array<Record<string, any>>>([])
const orphans = ref<Array<{ id: number; path: string; detected_at: string }>>([])
const verifyMessage = ref("")
const busy = ref<number | null>(null)
const message = ref("")

async function load() {
  const all = await $fetch("/api/queue/tidy")
  queue.value = (all as TidyRow[]).filter((r) => r.status === "en_attente")
  verifyList.value = await $fetch("/api/models", { params: { limit: 200, verify: 1 } }).catch(() => [])
  orphans.value = await $fetch("/api/queue/orphans").catch(() => [])
}

async function removeOrphan(o: { id: number; path: string }) {
  if (!confirm(t("queues.orphanConfirm", { path: o.path }))) return
  await $fetch(`/api/queue/orphans/${o.id}`, { method: "DELETE" })
  await load()
}
onMounted(load)

async function validate(row: TidyRow) {
  busy.value = row.id
  try {
    const res = await $fetch(`/api/queue/tidy/${row.id}/validate`, { method: "POST", body: {} })
    message.value = res.duplicate ? t("queues.tidyDuplicate", { target: res.target }) : t("queues.tidyDone", { target: res.target })
  } catch (err: any) {
    message.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    busy.value = null
    await load()
  }
}

async function dismiss(row: TidyRow) {
  await $fetch(`/api/queue/tidy/${row.id}/dismiss`, { method: "POST" })
  await load()
}

async function acceptVerify(m: Record<string, any>) {
  const suggestion = (m.verify_suggestion ?? "").replace(/\s*\(\d+\s*%\)$/, "")
  const license = prompt(t("queues.licensePrompt"), suggestion)
  if (license == null) return
  try {
    await $fetch(`/api/models/${m.id}/verify`, { method: "POST", body: { action: "accept", license } })
    verifyMessage.value = t("queues.verifyLocked", { license, name: m.name })
  } catch (err: any) {
    verifyMessage.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  }
  await load()
}

async function dismissVerify(m: Record<string, any>) {
  await $fetch(`/api/models/${m.id}/verify`, { method: "POST", body: { action: "dismiss" } })
  verifyMessage.value = t("queues.verifyDismissed", { name: m.name })
  await load()
}
</script>

<template>
  <main>
    <h1>{{ t("queues.title") }}</h1>
    <p v-if="message" class="panel small">{{ message }}</p>
    <p v-if="verifyMessage" class="panel small">{{ verifyMessage }}</p>

    <div class="panel">
      <h2 style="margin-top: 0">{{ t("queues.tidyTitle", { n: queue.length }) }}</h2>
      <p class="small muted">{{ t("queues.tidyHint") }}</p>
      <div v-for="row in queue" :key="row.id" style="border-top: 1px solid var(--border); padding: 0.7rem 0">
        <strong>{{ row.proposed.name ?? row.source_path }}</strong>
        <span class="badge" :class="row.confidence === 'haute' ? 'ok' : 'warn'" style="margin-left: 0.5rem">{{ t("queues.confidence", { level: tConfidence(row.confidence) }) }}</span>
        <div class="small muted">
          {{ t("queues.proposedDestination") }} {{ row.proposed.category }} / <template v-if="row.proposed.license">{{ row.proposed.license }} / </template>{{ row.proposed.creator }} / {{ row.proposed.collection }} / {{ row.proposed.name }}
          <span v-if="row.note"> · {{ row.note }}</span>
        </div>
        <div style="margin-top: 0.4rem; display: flex; gap: 0.5rem">
          <button class="primary small" :disabled="busy === row.id" @click="validate(row)">{{ busy === row.id ? "…" : t("queues.validateBtn") }}</button>
          <button class="small" @click="dismiss(row)">{{ t("queues.ignoreBtn") }}</button>
        </div>
      </div>
      <p v-if="!queue.length" class="muted small">{{ t("queues.emptyQueue") }}</p>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">{{ t("queues.verifyTitle", { n: verifyList.length }) }}</h2>
      <p class="small muted">{{ t("queues.verifyHint") }}</p>
      <div v-for="m in verifyList" :key="m.id" style="border-top: 1px solid var(--border); padding: 0.5rem 0">
        <NuxtLink :to="`/models/${m.id}`">{{ m.name }}</NuxtLink>
        <span v-if="m.verify_suggestion" class="badge warn" style="margin-left: 0.5rem">? {{ m.verify_suggestion }}</span>
        <div style="margin-top: 0.3rem; display: flex; gap: 0.5rem">
          <button class="primary small" @click="acceptVerify(m)">{{ t("queues.acceptBtn") }}</button>
          <button class="small" @click="dismissVerify(m)">{{ t("queues.dismissBtn") }}</button>
        </div>
      </div>
      <p v-if="!verifyList.length" class="muted small">{{ t("queues.emptyQueue") }}</p>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">{{ t("queues.orphansTitle", { n: orphans.length }) }}</h2>
      <p class="small muted">{{ t("queues.orphanHint") }}</p>
      <div v-for="o in orphans" :key="o.id" style="border-top: 1px solid var(--border); padding: 0.5rem 0">
        <code class="small">{{ o.path }}</code>
        <button class="danger small" style="margin-left: 0.6rem" @click="removeOrphan(o)">{{ t("queues.cleanBtn") }}</button>
      </div>
      <p v-if="!orphans.length" class="muted small">{{ t("queues.noOrphans") }}</p>
    </div>
  </main>
</template>