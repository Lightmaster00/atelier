<script setup lang="ts">
interface QueueItem {
  id: number; model_id: number; model_name: string | null; model_path: string; variant_name: string | null
  status: "a_imprimer" | "en_cours" | "fait"; note: string | null; added_by: string | null; created_at: string; updated_at: string
}

const { t } = useI18n()
const items = ref<QueueItem[]>([])
const message = ref("")

async function load() {
  items.value = await $fetch<QueueItem[]>("/api/print-queue")
}
onMounted(load)

const groups = computed(() => (["en_cours", "a_imprimer", "fait"] as const).map((status) => ({
  status,
  items: items.value.filter((i) => i.status === status),
})))

function title(i: QueueItem) {
  return i.model_name ?? i.model_path.split("/").pop() ?? `#${i.model_id}`
}

async function act(fn: () => Promise<unknown>) {
  message.value = ""
  try {
    await fn()
    await load()
  } catch (err: any) {
    message.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  }
}

const setStatus = (i: QueueItem, status: QueueItem["status"]) =>
  act(() => $fetch(`/api/print-queue/${i.id}`, { method: "PATCH", body: { status } }))
const remove = (i: QueueItem) => act(() => $fetch(`/api/print-queue/${i.id}`, { method: "DELETE" }))
const clearDone = () => act(() => $fetch("/api/print-queue/done", { method: "DELETE" }))
</script>

<template>
  <main>
    <h1>{{ t("queue.title") }}</h1>
    <p class="muted">{{ t("queue.hint") }}</p>
    <p v-if="message" class="badge bad">{{ message }}</p>

    <p v-if="!items.length" class="panel muted" data-testid="queue-empty">{{ t("queue.empty") }}</p>

    <template v-for="g in groups" :key="g.status">
      <div v-if="g.items.length" class="panel" :data-testid="`queue-${g.status}`">
        <div style="display: flex; align-items: center; gap: 0.6rem">
          <h2 style="margin: 0">{{ t(`queue.status.${g.status}`) }} <span class="muted small">({{ g.items.length }})</span></h2>
          <button v-if="g.status === 'fait'" class="small" style="margin-left: auto" @click="clearDone">{{ t("queue.clearDone") }}</button>
        </div>
        <table style="margin-top: 0.6rem">
          <tbody>
            <tr v-for="i in g.items" :key="i.id">
              <td>
                <NuxtLink :to="`/models/${i.model_id}`">{{ title(i) }}</NuxtLink>
                <span v-if="i.variant_name" class="muted small"> · {{ i.variant_name }}</span>
                <div v-if="i.note" class="small">{{ i.note }}</div>
              </td>
              <td class="small muted when" style="white-space: nowrap">
                {{ i.added_by ? t("queue.addedBy", { name: i.added_by }) : "" }} {{ i.created_at.slice(0, 10) }}
              </td>
              <td style="white-space: nowrap; text-align: right">
                <button v-if="i.status === 'a_imprimer'" class="small" @click="setStatus(i, 'en_cours')">{{ t("queue.start") }}</button>
                <button v-if="i.status === 'en_cours'" class="small" @click="setStatus(i, 'fait')">{{ t("queue.finish") }}</button>
                <button v-if="i.status !== 'a_imprimer'" class="small" @click="setStatus(i, 'a_imprimer')">{{ t("queue.backToQueue") }}</button>
                <button class="small" :aria-label="t('queue.remove')" :title="t('queue.remove')" @click="remove(i)">✕</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </main>
</template>

<style scoped>
@media (max-width: 820px) { .when { display: none; } td { padding-inline: 0.2rem; } }
</style>
