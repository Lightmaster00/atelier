<script setup lang="ts">
/** The model picked in the grid, without leaving it. */
const props = defineProps<{ id: number }>()
const emit = defineEmits<{ close: [] }>()
const { t, tType } = useI18n()
const { nobody } = useLibraryNames()
const shortlist = useShortlist()
const { refresh } = useOverview()
const data = ref<any>(null)
const shot = ref(0)
const added = ref("")
let request = 0
watch(() => props.id, async (id) => {
  const mine = ++request
  added.value = ""
  const res = await $fetch<any>(`/api/models/${id}`).catch(() => null)
  if (mine === request) { data.value = res; shot.value = 0 }
}, { immediate: true })
const pictures = computed<Array<{ small: string; large: string }>>(() => (data.value?.files ?? []).filter((f: any) => f.thumb_url).slice(0, 8).map((f: any) => ({ small: f.thumb_url, large: f.large_url })))
const size = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} ${t("unit.gb")}` : `${Math.max(1, Math.round(n / 1e6))} ${t("unit.mb")}`)
async function queue() {
  try { await $fetch("/api/print-queue", { method: "POST", body: { model_id: props.id } }); added.value = t("queue.added"); refresh() } catch (err: any) { added.value = t("common.failed", { msg: err.statusMessage ?? err.message }) }
}
</script>

<template>
  <aside class="peek" :aria-label="t('peek.title')">
    <button class="shut" :aria-label="t('peek.close')" @click="emit('close')"><AppIcon name="close" /></button>
    <template v-if="data">
      <ModelPicture :key="id" :cover="pictures[shot]?.large" :drawing="data.model.render ? `/api/preview/${data.model.render}` : null" :seed="id" />
      <div v-if="pictures.length > 1" class="strip">
        <button v-for="(p, i) in pictures" :key="p.small" :aria-pressed="i === shot" :aria-label="t('peek.photo', { n: i + 1 })" @click="shot = i"><img :src="p.small" alt="" loading="lazy" /></button>
      </div>
      <h2>{{ data.model.name }}</h2>
      <p class="links">
        <NuxtLink v-if="data.model.license" :to="{ path: '/', query: { license: data.model.license } }">{{ data.model.license }}</NuxtLink>
        <NuxtLink v-if="!nobody(data.model.creator)" :to="{ path: '/', query: { creator: data.model.creator } }">{{ data.model.creator }}</NuxtLink>
      </p>
      <div class="acts">
        <NuxtLink class="primary" :to="`/models/${id}`">{{ t("peek.open") }}</NuxtLink>
        <button @click="queue">{{ t("peek.queue") }}</button>
        <button :aria-pressed="shortlist.has(id)" :aria-label="t('choose.keepShort')" :title="t('choose.keepShort')" @click="shortlist.toggle(id)"><AppIcon name="heart" :filled="shortlist.has(id)" /></button>
      </div>
      <p v-if="added" class="small" role="status">{{ added }}</p>
      <dl>
        <div v-if="data.summary.dims"><dt>{{ t("summary.height") }}</dt><dd class="num">{{ Math.round(data.summary.dims[2]) }} mm</dd></div>
        <div><dt>{{ t("summary.parts") }}</dt><dd class="num">{{ data.summary.parts }}</dd></div>
        <div v-if="data.summary.largest_part"><dt>{{ t("summary.largest") }}</dt><dd class="num">{{ data.summary.largest_part.map(Math.round).join(" × ") }} mm</dd></div>
        <div v-if="data.model.type"><dt>{{ t("filter.type") }}</dt><dd>{{ tType(data.model.type) }}</dd></div>
        <div v-if="data.model.total_size"><dt>{{ t("peek.size") }}</dt><dd class="num">{{ size(data.model.total_size) }}</dd></div>
        <div v-for="p in data.summary.printers" :key="p.id"><dt>{{ p.name }}</dt><dd :class="p.fits ? 'ok' : 'bad'">{{ p.fits ? t("summary.fits") : t("summary.tooBig", { pct: Math.floor(p.max_scale * 100) }) }}</dd></div>
      </dl>
    </template>
  </aside>
</template>

<style scoped>
.peek { position: sticky; top: 1rem; max-height: calc(100vh - 2rem); overflow-y: auto; background: var(--panel); border-radius: var(--r-l); padding: 1rem; scrollbar-width: thin; }
.shut { position: absolute; z-index: 1; top: 1.4rem; right: 1.4rem; padding: 0.4rem; border: 0; }
.peek > .picture { border-radius: var(--r-m); }
.strip { display: grid; grid-template-columns: repeat(8, 1fr); gap: 4px; margin-top: 4px; }
.strip button { padding: 0; border: 0; border-radius: var(--r-s); overflow: hidden; opacity: 0.65; }
.strip button[aria-pressed="true"] { opacity: 1; outline: 2px solid var(--accent); }
.strip img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; }
h2 { font-size: 1.3rem; line-height: 1.2; margin: 0.9rem 0 0.2rem; overflow-wrap: anywhere; }
.links { display: flex; flex-wrap: wrap; gap: 0.1rem 0.9rem; margin: 0 0 0.9rem; }
.acts { display: flex; gap: 0.45rem; }
.acts .primary { flex: 1; }
.acts > * { white-space: nowrap; padding-inline: 0.9rem; }
.acts [aria-pressed="true"] { color: var(--accent); }
dl { margin: 1rem 0 0; }
dl div { display: flex; justify-content: space-between; gap: 1rem; padding: 0.42rem 0; border-top: 1px solid var(--border); }
dt { color: var(--muted); }
dd { margin: 0; text-align: right; font-weight: 560; }
dd.ok { color: var(--ok); } dd.bad { color: var(--bad); }
</style>
