<script setup lang="ts">
import type { CardModel } from "./ModelCard.vue"
export type HeroModel = CardModel & { photo_url?: string | null }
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

const wide = ref(new Set<number>()) // a landscape photo is shown whole
const broken = ref(new Set<number>())
function measure(e: Event, id: number) { const i = e.target as HTMLImageElement; if (i.naturalWidth > i.naturalHeight * 1.2) wide.value = new Set(wide.value).add(id) }

function turn(by: number) { const n = list.value.length; at.value = (at.value + by + n) % n; note.value = "" }
/** Place of a card: 0 in front, then the next ones; the one just left waits on the other side. */
const place = (i: number) => { const n = list.value.length, d = (i - at.value + n) % n; return n > 2 && d === n - 1 ? -1 : d }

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
        <button class="pill small" :disabled="loading" @click="others">{{ t("hero.others") }}</button>
      </div>
    </div>
    <div class="stage" @pointerdown="down" @pointerup="up" @pointercancel="from = null" @dragstart.prevent>
      <NuxtLink
        v-for="(m, i) in list" :key="m.id" class="card" :data-place="place(i)" :style="{ '--d': place(i), ...paintStyle(paintOf(m.id)) }"
        :to="`/models/${m.id}`" tabindex="-1" aria-hidden="true" @click.capture="choose($event, i)"
      >
        <img v-if="wide.has(m.id)" class="fill" :src="m.photo_url!" alt="" />
        <img v-if="m.photo_url && !broken.has(m.id)" :src="place(i) <= 3 ? m.photo_url : undefined" alt="" draggable="false" :class="{ whole: wide.has(m.id) }" @load="measure($event, m.id)" @error="broken = new Set(broken).add(m.id)" />
        <ModelPicture v-else :drawing="m.render_url" :seed="m.id" />
      </NuxtLink>
    </div>
  </section>
</template>

<style scoped>
.hero { --tall: clamp(23rem, 62vh, 35rem); --wide: calc(var(--tall) * 0.8); position: relative; isolation: isolate; display: grid; grid-template-columns: minmax(0, 46fr) minmax(0, 54fr); align-items: center; background: var(--ground); color: #fff; padding: 2.2rem 0 2.8rem; overflow: hidden; }
.words { display: grid; gap: 1.5rem; justify-items: start; align-self: end; padding: 0 2rem 0 3rem; }
.words > div:first-child { display: grid; gap: 0.9rem; min-width: 0; max-width: 100%; }
h1 { margin: 0; font-size: clamp(2.6rem, 5.2vw, 5rem); line-height: 0.95; font-weight: 800; letter-spacing: -0.045em; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; padding-bottom: 0.1em; }
h1 a { color: inherit; } h1 a:hover { text-decoration: none; }
p { margin: 0; font-size: 1.2rem; }
.acts, .turn { display: flex; flex-wrap: wrap; align-items: center; gap: 0.7rem; }
.turn { margin-top: 0.6rem; gap: 0.6rem; }
.turn .num { min-width: 3.2rem; text-align: center; font-weight: 600; }
.pill, .round { border: 0; border-radius: 99px; background: rgb(0 0 0 / 0.42); color: #fff; }
.pill { display: inline-flex; align-items: center; min-height: 3.2rem; padding: 0 1.7rem; font-size: 1.1rem; font-weight: 600; }
.pill.small { min-height: 2.9rem; padding: 0 1.3rem; font-size: 1rem; }
.pill.main { background: #fff; color: var(--ground); }
.pill:hover { text-decoration: none; }
.round { width: 2.9rem; height: 2.9rem; display: grid; place-items: center; padding: 0; }
.round.next svg { transform: scaleX(-1); }
.pill:not(.main):hover, .round:hover { background: rgb(0 0 0 / 0.62); }
.pill:focus-visible, .round:focus-visible { outline-color: #fff; }

.stage { position: relative; height: var(--tall); touch-action: pan-y; user-select: none; }
.card { position: absolute; left: 0; top: 0; width: var(--wide); height: var(--tall); border-radius: 28px; overflow: hidden; background: #0e0c10; transform-origin: left center; pointer-events: none; opacity: 0; }
.card img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 35%; display: block; }
.card img.whole { position: relative; object-fit: contain; }
.card img.fill { position: absolute; inset: -12%; width: 124%; height: 124%; filter: blur(26px) brightness(0.75); }
.card .picture { height: 100%; aspect-ratio: auto; }
.card[data-place="0"] { transform: none; opacity: 1; z-index: 3; pointer-events: auto; }
.card[data-place="1"] { transform: translateX(calc(var(--wide) + 1.4rem)) scale(0.84); opacity: 1; z-index: 2; pointer-events: auto; }
.card[data-place="2"] { transform: translateX(calc(var(--wide) * 1.84 + 2.8rem)) scale(0.84); opacity: 1; z-index: 1; pointer-events: auto; }
.card[data-place="3"] { transform: translateX(calc(var(--wide) * 2.68 + 4.2rem)) scale(0.84); }
.card[data-place="-1"] { transform: translateX(calc(var(--wide) * -0.5)) scale(0.84); }
.card[data-place="1"] img:not(.fill), .card[data-place="2"] img:not(.fill) { filter: brightness(0.62); }
.card[data-place="1"]:hover img:not(.fill), .card[data-place="2"]:hover img:not(.fill) { filter: brightness(0.85); }
@media (prefers-reduced-motion: no-preference) {
  .hero { transition: background-color 0.45s; }
  .card { transition: transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.3s; }
  .card img { transition: filter 0.3s; }
}
@media (max-width: 900px) {
  .hero { --tall: min(54vh, 92vw); grid-template-columns: minmax(0, 1fr); gap: 1.4rem; padding: 1rem 0 1.8rem; }
  .stage { order: -1; margin-left: 1.1rem; }
  .card { border-radius: 22px; }
  .words { padding: 0 1.1rem; gap: 1.1rem; }
  h1 { font-size: clamp(2.3rem, 11vw, 3.4rem); -webkit-line-clamp: 3; }
}
</style>
