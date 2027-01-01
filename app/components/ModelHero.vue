<script setup lang="ts">
import type { CardModel } from "./ModelCard.vue"
export type HeroModel = CardModel & { photo_url: string; ratio: number }
/** A few models by their photo, one in front: buttons, arrows, a swipe or a click on the next one turn them. */
const props = defineProps<{ models: HeroModel[] }>()
const emit = defineEmits<{ ground: [colour: string] }>()
const { t } = useI18n()
const { nobody } = useLibraryNames()
const { refresh } = useOverview()
const list = ref(props.models)
const at = ref(0)
const model = computed(() => list.value[at.value]!)
const paint = computed(() => paintOf(model.value.id))
watch(() => props.models, (m) => { list.value = m; at.value = 0 })
watch(paint, (p) => emit("ground", p.ground), { immediate: true })
const about = computed(() => [model.value.license === "Original" ? null : model.value.license, nobody(model.value.creator) ? null : model.value.creator].filter(Boolean).join(", "))

function turn(by: number) { const n = list.value.length; at.value = (at.value + by + n) % n; note.value = "" }
/** Place of a card: 0 in front, then the next ones; the one just left waits on the other side. */
const place = (i: number) => { const n = list.value.length, d = (i - at.value + n) % n; return n > 2 && d === n - 1 ? -1 : d }

// A card has the shape of its photo: nothing cut, no band around. Each one stands after those before it.
const NEXT = 0.8
const spot = (i: number) => {
  const d = place(i), n = list.value.length
  if (d <= 0) return d
  let x = list.value[at.value]!.ratio
  for (let k = 1; k < d; k++) x += list.value[(at.value + k) % n]!.ratio * NEXT
  return x
}
const look = (m: HeroModel, i: number) => ({ "--ratio": m.ratio, "--x": spot(i), "--gaps": Math.max(0, place(i)) })

const round = ref(0)
const loading = ref(false)
async function others() {
  loading.value = true
  const more = await $fetch<{ heroes: HeroModel[] }>("/api/home", { query: { turn: ++round.value } }).catch(() => null)
  loading.value = false
  if (more?.heroes.length) { list.value = more.heroes; at.value = 0; note.value = "" }
}

let from: { x: number; y: number } | null = null
let swiped = false
function down(e: PointerEvent) { from = { x: e.clientX, y: e.clientY }; swiped = false }
function up(e: PointerEvent) {
  if (!from) return
  const dx = e.clientX - from.x, dy = e.clientY - from.y
  from = null
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) { swiped = true; turn(dx < 0 ? 1 : -1) }
}
function choose(e: MouseEvent, i: number) {
  if (swiped) { e.preventDefault(); swiped = false; return }
  if (i !== at.value) { e.preventDefault(); at.value = i; note.value = "" }
}

const note = ref("")
async function queue() {
  try { await $fetch("/api/print-queue", { method: "POST", body: { model_id: model.value.id } }); note.value = t("queue.added"); refresh() } catch (err: any) { note.value = t("common.failed", { msg: err.statusMessage ?? err.message }) }
}
</script>

<template>
  <section class="hero" :style="paintStyle(paint)" aria-roledescription="carousel" :aria-label="t('hero.label')" @keydown.left="turn(-1)" @keydown.right="turn(1)">
    <div class="words">
      <div aria-live="polite">
        <h1><NuxtLink :to="`/models/${model.id}`">{{ model.name }}</NuxtLink></h1>
        <p v-if="about">{{ about }}</p>
      </div>
      <div class="acts">
        <NuxtLink class="pill main" :to="{ path: `/models/${model.id}`, query: { view: '3d' } }">{{ t("home.open") }}</NuxtLink>
        <button class="pill" @click="queue">{{ note || t("peek.queue") }}</button>
      </div>
      <div class="turn">
        <button v-if="list.length > 1" class="round" :aria-label="t('hero.previous')" :title="t('hero.previous')" @click="turn(-1)"><AppIcon name="back" :size="24" /></button>
        <button v-if="list.length > 1" class="round next" :aria-label="t('hero.next')" :title="t('hero.next')" @click="turn(1)"><AppIcon name="back" :size="24" /></button>
        <span v-if="list.length > 1" class="num">{{ at + 1 }} / {{ list.length }}</span>
        <button class="more" :disabled="loading" @click="others">{{ t("hero.others") }}</button>
      </div>
    </div>
    <div class="stage" @pointerdown="down" @pointerup="up" @pointercancel="from = null" @dragstart.prevent>
      <NuxtLink v-for="(m, i) in list" :key="m.id" class="card" :data-place="Math.min(place(i), 4)" :style="look(m, i)" :to="`/models/${m.id}`" tabindex="-1" aria-hidden="true" @click.capture="choose($event, i)">
        <img v-if="place(i) <= 4" :src="m.photo_url" alt="" draggable="false" />
      </NuxtLink>
    </div>
  </section>
</template>

<style scoped>
.hero { --tall: clamp(22rem, calc(100vh - 17rem), 40rem); --gap: 1.2rem; position: relative; isolation: isolate; display: grid; grid-template-columns: minmax(0, 40fr) minmax(0, 60fr); align-items: center; background: var(--ground); color: #fff; padding: 1.4rem 0 2.6rem; overflow: hidden; }
.words { display: grid; gap: 1.6rem; justify-items: start; padding: 0 2.4rem 0 3rem; }
.words > div:first-child { display: grid; gap: 0.9rem; min-width: 0; max-width: 100%; }
h1 { margin: 0; font-size: clamp(2.5rem, 4.6vw, 4.8rem); line-height: 0.96; font-weight: 800; letter-spacing: -0.045em; overflow-wrap: break-word; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; padding-bottom: 0.1em; }
h1 a { color: inherit; } h1 a:hover { text-decoration: none; }
p { margin: 0; font-size: 1.2rem; }
.acts, .turn { display: flex; flex-wrap: wrap; align-items: center; gap: 0.7rem; }
.turn { gap: 0.6rem; }
.turn .num { min-width: 3.2rem; text-align: center; font-weight: 600; }
.pill, .round { border: 0; border-radius: 99px; background: rgb(0 0 0 / 0.38); color: #fff; }
.pill { display: inline-flex; align-items: center; min-height: 3.2rem; padding: 0 1.7rem; font-size: 1.1rem; font-weight: 600; }
.pill.main { background: #fff; color: var(--ground); }
.pill:hover { text-decoration: none; }
.round { width: 2.9rem; height: 2.9rem; display: grid; place-items: center; padding: 0; }
.round.next svg { transform: scaleX(-1); }
.pill:not(.main):hover, .round:hover { background: rgb(0 0 0 / 0.6); }
.pill:focus-visible, .round:focus-visible, .more:focus-visible { outline-color: #fff; }
.more { border: 0; background: none; color: #fff; padding: 0.6rem; text-decoration: underline; text-underline-offset: 0.22em; text-decoration-color: rgb(255 255 255 / 0.45); }
.more:hover { text-decoration-color: #fff; }

.stage { position: relative; height: var(--tall); touch-action: pan-y; user-select: none; }
.card { position: absolute; left: 0; bottom: 0; height: var(--tall); width: calc(var(--tall) * var(--ratio)); border-radius: 24px; overflow: hidden; background: rgb(0 0 0 / 0.35); transform-origin: left bottom; pointer-events: none; opacity: 0; translate: calc(var(--tall) * var(--x) + var(--gap) * var(--gaps)) 0; }
.card img { width: 100%; height: 100%; object-fit: cover; display: block; }
.card[data-place="0"] { opacity: 1; pointer-events: auto; }
.card[data-place="1"], .card[data-place="2"], .card[data-place="3"] { scale: 0.8; opacity: 1; pointer-events: auto; }
.card[data-place="4"] { scale: 0.8; }
.card[data-place="-1"] { scale: 0.8; translate: calc(var(--tall) * -0.5) 0; }
@media (prefers-reduced-motion: no-preference) {
  .hero { transition: background-color 0.45s; }
  .card { transition: translate 0.5s cubic-bezier(0.2, 0.8, 0.2, 1), scale 0.5s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.3s; }
}
@media (max-width: 900px) {
  .hero { --tall: min(50vh, 88vw); --gap: 0.8rem; grid-template-columns: minmax(0, 1fr); gap: 1.4rem; padding: 0.6rem 0 1.8rem; }
  .stage { order: -1; margin-left: 1.1rem; }
  .card { border-radius: 20px; }
  .words { padding: 0 1.1rem; gap: 1.1rem; }
  h1 { font-size: clamp(2.2rem, 10.5vw, 3.2rem); -webkit-line-clamp: 3; }
}
</style>
