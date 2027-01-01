<script setup lang="ts">
import type { CardModel } from "./ModelCard.vue"
import type { HeroModel } from "./ModelHero.vue"
/** Entrance of the library: a few models of the day, a shelf per category, the universes in full letters. */
interface Home { heroes: HeroModel[]; recent: CardModel[]; shelves: Array<{ value: string; count: number; models: CardModel[] }>; universes: Array<{ value: string; count: number }> }
const { t } = useI18n()
const { nobody, categoryName } = useLibraryNames()
const ground = useGround()
const home = useState<Home | null>("atelier-home", () => null)
const error = ref("")
const INKS = ["", "#ff8d7a", "", "#ffd24a", "", "#7fd2ff", "", "#8fe0a2", "#d6c6ff"]
const about = (m: CardModel) => [m.license === "Original" ? null : m.license, nobody(m.creator) ? null : m.creator].filter(Boolean).join(", ")
const colour = async (c: string) => { await nextTick(); ground.value = c } // after the page before has given its own back
onMounted(async () => {
  await nextTick()
  try { home.value = await $fetch<Home>("/api/home") } catch (err: any) { error.value = t("common.failed", { msg: err.statusMessage ?? err.message }) }
})
onBeforeUnmount(() => { ground.value = null })
</script>

<template>
  <p v-if="error" class="panel bad">{{ error }}</p>
  <p v-else-if="!home" class="muted wait">{{ t("common.loading") }}</p>
  <div v-else>
    <ModelHero v-if="home.heroes.length" :models="home.heroes" @ground="colour" />
    <div class="shelves">
      <p v-if="!home.heroes.length && !home.shelves.length" class="blank">{{ t("home.none") }} <NuxtLink :to="{ path: '/', query: { view: 'all' } }">{{ t("home.seeAll") }}</NuxtLink></p>
      <section v-if="home.recent.length">
        <header><h2>{{ t("home.recent") }}</h2><NuxtLink :to="{ path: '/', query: { view: 'all', state: 'complete', sort: 'recent' } }">{{ t("home.seeAll") }}</NuxtLink></header>
        <div class="posters"><ModelCard v-for="m in home.recent" :key="m.id" :model="m" :subtitle="about(m)" /></div>
      </section>
      <template v-for="(s, i) in home.shelves" :key="s.value">
        <section>
          <header><h2>{{ categoryName(s.value) }}</h2><NuxtLink :to="{ path: '/', query: { category: s.value, state: 'complete' } }">{{ t("home.seeMany", { n: s.count.toLocaleString() }) }}</NuxtLink></header>
          <div class="posters"><ModelCard v-for="m in s.models" :key="m.id" :model="m" :subtitle="about(m)" /></div>
        </section>
        <section v-if="i === 0 && home.universes.length > 1">
          <h2>{{ t("browse.licenses") }}</h2>
          <p class="names">
            <NuxtLink v-for="(u, n) in home.universes" :key="u.value" :to="{ path: '/', query: { license: u.value, state: 'complete' } }" :style="{ '--ink': INKS[n % INKS.length] || 'var(--text)' }">{{ u.value }}</NuxtLink>
            <NuxtLink :to="{ path: '/', query: { view: 'licenses' } }" class="all">{{ t("home.allUniverses") }}</NuxtLink>
          </p>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.wait, .bad { margin: 2rem 3rem; }
.shelves { display: grid; grid-template-columns: minmax(0, 1fr); gap: 3.2rem; padding: 2.6rem 3rem 4rem; }
header { display: flex; align-items: baseline; gap: 1.2rem; }
h2 { margin: 0 0 1.1rem; font-size: 1.85rem; font-weight: 800; letter-spacing: -0.035em; }
header a { color: var(--muted); font-size: 1.05rem; }
.posters { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 1rem; }
.names { display: flex; flex-wrap: wrap; gap: 0 2rem; margin: 0; font-size: clamp(2rem, 4.1vw, 3.7rem); line-height: 1.12; font-weight: 800; letter-spacing: -0.045em; }
.names a { color: var(--ink); text-decoration: none; }
.names a:hover { text-decoration: underline; text-decoration-thickness: 3px; text-underline-offset: 0.12em; }
.names .all { color: var(--muted); }
:global(:root[data-theme="light"] .names a:not(.all)) { color: var(--text); }
@media (max-width: 1300px) { .posters { grid-template-columns: repeat(5, minmax(0, 1fr)); } .posters > :nth-child(6) { display: none; } }
@media (max-width: 900px) {
  .shelves { padding: 1.8rem 1.1rem 7rem; gap: 2.4rem; }
  .posters { display: flex; overflow-x: auto; scroll-snap-type: x proximity; margin-inline: -1.1rem; padding-inline: 1.1rem; scrollbar-width: none; }
  .posters > * { flex: 0 0 62vw; max-width: 15rem; scroll-snap-align: center; } .posters > :nth-child(6) { display: block; }
  .names { gap: 0 1.2rem; }
}
</style>
