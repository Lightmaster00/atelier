<script setup lang="ts">
interface QueueItem {
  id: number; model_id: number; model_name: string | null; model_path: string; variant_name: string | null
  status: "a_imprimer" | "en_cours" | "fait"; note: string | null; added_by: string | null; license: string | null; cover: string | null; drawing: string | null; created_at: string; updated_at: string
}

const { t } = useI18n()
const items = ref<QueueItem[]>([])
const message = ref("")
const loaded = ref(false)
const { refresh } = useOverview()

async function load() {
  try { items.value = await $fetch<QueueItem[]>("/api/print-queue"); loaded.value = true }
  catch (err: any) { message.value = t("common.failed", { msg: err.statusMessage ?? err.message }) }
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
    refresh()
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
    <p v-if="message" class="badge bad">{{ message }}</p>
    <div v-if="loaded && !items.length" class="blank" data-testid="queue-empty"><strong>{{ t("queue.blank") }}</strong>{{ t("queue.empty") }} <NuxtLink to="/">{{ t("queue.browse") }}</NuxtLink></div>

    <template v-for="g in groups" :key="g.status">
      <section v-if="g.items.length" :data-testid="`queue-${g.status}`">
        <header><h2>{{ t(`queue.status.${g.status}`) }} <span class="muted num">{{ g.items.length }}</span></h2><button v-if="g.status === 'fait'" class="ghost" @click="clearDone">{{ t("queue.clearDone") }}</button></header>
        <ul :class="g.status">
          <li v-for="i in g.items" :key="i.id">
            <NuxtLink :to="`/models/${i.model_id}`" class="pic" :aria-label="title(i)"><ModelPicture :cover="i.cover" :drawing="i.drawing" :seed="i.model_id" /></NuxtLink>
            <div>
              <NuxtLink :to="`/models/${i.model_id}`"><strong>{{ title(i) }}</strong></NuxtLink>
              <span class="muted small">{{ [i.license, i.variant_name === "Racine" ? null : i.variant_name].filter(Boolean).join(", ") }}</span>
              <p v-if="i.note">{{ i.note }}</p>
              <span class="small muted">{{ i.added_by ? t("queue.addedBy", { name: i.added_by }) : "" }} {{ i.created_at.slice(0, 10) }}</span>
            </div>
            <div class="acts">
              <button v-if="i.status === 'a_imprimer'" class="primary" @click="setStatus(i, 'en_cours')">{{ t("queue.start") }}</button>
              <button v-if="i.status === 'en_cours'" class="primary" @click="setStatus(i, 'fait')">{{ t("queue.finish") }}</button>
              <button v-if="i.status !== 'a_imprimer'" @click="setStatus(i, 'a_imprimer')">{{ t("queue.backToQueue") }}</button>
              <button class="ghost" :aria-label="t('queue.remove')" :title="t('queue.remove')" @click="remove(i)"><AppIcon name="close" :size="15" /></button>
            </div>
          </li>
        </ul>
      </section>
    </template>
  </main>
</template>

<style scoped>
section { max-width: 62rem; }
header { display: flex; align-items: center; justify-content: space-between; }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; }
li { display: grid; grid-template-columns: 5.5rem minmax(0, 1fr) auto; gap: 1.1rem; align-items: center; background: var(--panel); border-radius: var(--r-l); padding: 0.6rem 1rem 0.6rem 0.6rem; }
.pic .picture { border-radius: var(--r-m); }
li a strong { color: var(--text); font-size: 1.05rem; margin-right: 0.6rem; }
li p { margin: 0.2rem 0; }
li div:not(.acts) > .small:last-child { display: block; }
.en_cours li { grid-template-columns: 9rem minmax(0, 1fr) auto; outline: 2px solid var(--accent); }
.fait li { background: none; border: 1px solid var(--border); grid-template-columns: 3.4rem minmax(0, 1fr) auto; }
.acts { display: flex; gap: 0.4rem; align-items: center; }
@media (max-width: 700px) { li, .en_cours li { grid-template-columns: 4.5rem minmax(0, 1fr); } .acts { grid-column: 1 / -1; } .acts .primary { flex: 1; } }
</style>
