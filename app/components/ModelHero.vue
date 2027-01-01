<script setup lang="ts">
import type { CardModel } from "./ModelCard.vue"
/** The model of the day, by its photo: whole on the right, and blurred behind the words. */
const props = defineProps<{ model: CardModel & { photo_url?: string | null } }>()
const { t } = useI18n()
const { nobody } = useLibraryNames()
const { refresh } = useOverview()
const broken = ref(false)
const note = ref("")
const about = computed(() => [props.model.license === "Original" ? null : props.model.license, nobody(props.model.creator) ? null : props.model.creator].filter(Boolean).join(", "))
async function queue() {
  try { await $fetch("/api/print-queue", { method: "POST", body: { model_id: props.model.id } }); note.value = t("queue.added"); refresh() } catch (err: any) { note.value = t("common.failed", { msg: err.statusMessage ?? err.message }) }
}
</script>

<template>
  <section class="hero" :style="paintStyle(paintOf(model.id))">
    <template v-if="model.photo_url && !broken">
      <img class="behind" :src="model.photo_url" alt="" aria-hidden="true" />
      <NuxtLink class="art" :to="`/models/${model.id}`" tabindex="-1" aria-hidden="true"><img :src="model.photo_url" alt="" @error="broken = true" /></NuxtLink>
    </template>
    <div v-else class="art"><ModelPicture :drawing="model.render_url" :seed="model.id" /></div>
    <div class="words">
      <h1><NuxtLink :to="`/models/${model.id}`">{{ model.name }}</NuxtLink></h1>
      <p v-if="about">{{ about }}</p>
      <div>
        <NuxtLink class="pill main" :to="{ path: `/models/${model.id}`, query: { view: '3d' } }">{{ t("home.open") }}</NuxtLink>
        <button class="pill" @click="queue">{{ t("peek.queue") }}</button>
      </div>
      <p v-if="note" role="status">{{ note }}</p>
    </div>
  </section>
</template>

<style scoped>
.hero { position: relative; isolation: isolate; background: var(--ground); color: #fff; height: max(30rem, min(42rem, 76vh)); display: flex; overflow: hidden; }
.behind { position: absolute; inset: -4rem; z-index: -1; width: calc(100% + 8rem); height: calc(100% + 8rem); object-fit: cover; filter: blur(42px) brightness(0.42) saturate(1.25); }
.art { position: absolute; inset: 0 0 0 40%; display: flex; justify-content: flex-end; }
.art img { max-width: 100%; height: 100%; object-fit: contain; object-position: right center; mask-image: linear-gradient(to right, transparent, #000 24%); }
.art .picture { height: 100%; aspect-ratio: auto; }
.words { position: relative; z-index: 1; align-self: flex-end; width: min(40rem, 50%); padding: 2rem 0 3rem 3rem; display: grid; gap: 1.1rem; justify-items: start; }
h1 { margin: 0; font-size: clamp(2.6rem, 5.4vw, 5.2rem); line-height: 0.95; font-weight: 800; letter-spacing: -0.045em; overflow-wrap: break-word; max-width: 100%; }
h1 a { color: inherit; } h1 a:hover { text-decoration: none; }
p { margin: 0; font-size: 1.15rem; }
.words > div { display: flex; flex-wrap: wrap; gap: 0.7rem; }
.pill { display: inline-flex; align-items: center; min-height: 3.2rem; padding: 0 1.7rem; border: 0; border-radius: 99px; background: rgb(0 0 0 / 0.5); color: #fff; font-size: 1.1rem; font-weight: 600; }
.pill.main { background: #fff; color: #17141b; }
.pill:hover { text-decoration: none; }
.pill:focus-visible { outline-color: #fff; }
@media (max-width: 900px) {
  .hero { flex-direction: column; height: auto; }
  .art { position: relative; inset: auto; height: 52vh; justify-content: center; }
  .art img { object-position: center; mask-image: none; }
  .words { align-self: stretch; width: auto; padding: 1.2rem 1.1rem 1.8rem; }
}
</style>
