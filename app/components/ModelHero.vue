<script setup lang="ts">
import { defaultGroup } from "~~/shared/assembly"
import type { CardModel } from "./ModelCard.vue"
/** The model of the day: its drawing at once, the real parts as soon as they are read. */
const props = defineProps<{ model: CardModel }>()
const { t } = useI18n()
const { nobody } = useLibraryNames()
const { refresh } = useOverview()
const paint = computed(() => paintOf(props.model.id))
const data = ref<any>(null)
const shown = ref(false)
const note = ref("")
const parts = computed(() => {
  const meshes = (data.value?.files ?? []).filter((f: any) => !f.is_image)
  const group = defaultGroup(meshes.map((f: any) => ({ ...f, variant: f.variant_name, hasMesh: !!f.preview_url }))).files as any[]
  return (group.length ? group : meshes).filter((f: any) => f.preview_url).map((f: any) => ({ id: f.id, name: f.rel_path, bbox: f.bbox, preview_url: f.preview_url, fine: f.ext === ".stl" ? { url: `/api/file?path=${encodeURIComponent(`${data.value.model.path}/${f.rel_path}`)}`, size: f.size } : null }))
})
const about = computed(() => [props.model.license === "Original" ? null : props.model.license, nobody(props.model.creator) ? null : props.model.creator, data.value?.summary?.dims ? `${Math.round(data.value.summary.dims[2])} mm` : null].filter(Boolean).join(", "))
onMounted(async () => { data.value = await $fetch(`/api/models/${props.model.id}`).catch(() => null) })
async function queue() {
  try { await $fetch("/api/print-queue", { method: "POST", body: { model_id: props.model.id } }); note.value = t("queue.added"); refresh() } catch (err: any) { note.value = t("common.failed", { msg: err.statusMessage ?? err.message }) }
}
</script>

<template>
  <section class="hero" :style="paintStyle(paint)">
    <div class="art">
      <ModelPicture v-if="!shown" :drawing="model.render_url" :seed="model.id" />
      <AssemblyViewer v-if="parts.length" bare :parts="parts" :up="data.up" :tint="paint.resin" @shown="shown = true" />
    </div>
    <div class="words">
      <h1><NuxtLink :to="`/models/${model.id}`">{{ model.name }}</NuxtLink></h1>
      <p v-if="about">{{ about }}</p>
      <div>
        <NuxtLink class="pill main" :to="`/models/${model.id}`">{{ t("home.open") }}</NuxtLink>
        <button class="pill" @click="queue">{{ t("peek.queue") }}</button>
      </div>
      <p v-if="note" role="status">{{ note }}</p>
    </div>
  </section>
</template>

<style scoped>
.hero { position: relative; background: var(--ground); color: #fff; min-height: min(36rem, 74vh); display: flex; overflow: hidden; }
.art { position: absolute; inset: 0 0 0 38%; }
.art .picture { height: 100%; aspect-ratio: auto; }
.words { position: relative; z-index: 1; align-self: flex-end; width: min(36rem, 58%); padding: 2rem 0 3rem 3rem; display: grid; gap: 1.1rem; justify-items: start; }
h1 { margin: 0; font-size: clamp(2.6rem, 6vw, 5.6rem); line-height: 0.93; font-weight: 800; letter-spacing: -0.045em; }
h1 a { color: inherit; } h1 a:hover { text-decoration: none; }
p { margin: 0; font-size: 1.15rem; }
.words > div { display: flex; flex-wrap: wrap; gap: 0.7rem; }
.pill { display: inline-flex; align-items: center; min-height: 3.2rem; padding: 0 1.7rem; border: 0; border-radius: 99px; background: rgb(0 0 0 / 0.42); color: #fff; font-size: 1.1rem; font-weight: 600; }
.pill.main { background: #fff; color: var(--ground); }
.pill:hover { text-decoration: none; }
.pill:focus-visible { outline-color: #fff; }
@media (max-width: 900px) {
  .hero { flex-direction: column; min-height: 0; }
  .art { position: relative; inset: auto; height: 46vh; }
  .words { width: auto; padding: 0.5rem 1.1rem 1.8rem; }
}
</style>
