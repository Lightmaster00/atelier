<script setup lang="ts">
/** Entrance of the library: licenses sorted by family, or creators. Original creations are sorted by creator. */
interface Group { value: string; label: string | null; count: number; universe: string; cover: string | null; drawing: string | null }
const props = defineProps<{ by: "license" | "creator"; category: string; nsfw: boolean }>()
const emit = defineEmits<{ categories: [list: Array<{ value: string; count: number }>] }>()
const { t } = useI18n()
const NONE = "__none__"
const FIRST = 12
const FAMILIES = ["comics", "games", "anime", "screen", "tabletop", "myths", "other"]

const main = ref<Group[]>([])
const originals = ref<Group[]>([])
const loading = ref(true)
const error = ref("")
const open = ref<Set<string>>(new Set())
let request = 0

async function load() {
  const mine = ++request
  loading.value = true
  error.value = ""
  const filter = { ...(props.category ? { category: props.category } : {}), nsfw: props.nsfw ? "show" : "hide" }
  const get = (query: Record<string, string>) => $fetch<{ categories: Array<{ value: string; count: number }>; groups: Group[] }>("/api/browse", { query: { ...filter, ...query } })
  try {
    const [a, b] = await Promise.all([get({ by: props.by }), props.by === "license" ? get({ by: "creator", license: "Original" }) : null])
    if (mine !== request) return
    main.value = a.groups
    originals.value = b?.groups ?? []
    emit("categories", a.categories)
  } catch (err: any) {
    if (mine === request) error.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    if (mine === request) loading.value = false
  }
}
watch(() => [props.by, props.category, props.nsfw], load, { immediate: true })

const nobody = (v: string) => !v || v === "Inconnu"
const creatorName = (g: Group) => (nobody(g.value) ? t("browse.unknownCreator") : g.value)
const query = (extra: Record<string, string>) => ({ query: { ...(props.category ? { category: props.category } : {}), ...(props.nsfw ? { nsfw: "show" } : {}), ...extra } })
const sum = (list: Group[]) => list.reduce((n, g) => n + g.count, 0)

const sections = computed(() => {
  if (props.by === "creator") return [{ key: "creators", title: "", total: 0, tiles: main.value.map((g) => ({ ...g, name: creatorName(g), to: query({ creator: nobody(g.value) ? NONE : g.value }) })) }]
  const families = FAMILIES.map((key) => {
    const list = main.value.filter((g) => g.universe === key)
    return { key, title: t(`universe.${key}`), total: sum(list), tiles: list.map((g) => ({ ...g, name: g.value || t("browse.noLicense"), to: query({ license: g.value || NONE }) })) }
  })
  return [...families, { key: "original", title: t("universe.original"), total: sum(originals.value), tiles: originals.value.map((g) => ({ ...g, name: creatorName(g), to: query({ license: "Original", creator: nobody(g.value) ? NONE : g.value }) })) }].filter((s) => s.tiles.length)
})
function flip(key: string) {
  const s = new Set(open.value)
  if (!s.delete(key)) s.add(key)
  open.value = s
}
</script>

<template>
  <p v-if="error" class="panel bad">{{ error }}</p>
  <p v-else-if="loading && !main.length" class="muted">{{ t("common.loading") }}</p>
  <p v-else-if="!main.length" class="panel muted">{{ t("index.empty") }}</p>
  <nav v-if="sections.length > 1" class="jump" :aria-label="t('browse.byLicense')">
    <a v-for="s in sections" :key="s.key" :href="`#${s.key}`">{{ s.title }} <span class="muted">{{ s.total.toLocaleString() }}</span></a>
  </nav>
  <section v-for="s in sections" :id="s.key" :key="s.key" class="family">
    <header v-if="s.title">
      <h2>{{ s.title }}</h2>
      <button v-if="s.tiles.length > FIRST" class="ghost small" :aria-expanded="open.has(s.key)" @click="flip(s.key)">{{ open.has(s.key) ? t("browse.showLess") : t("browse.showAll", { n: s.tiles.length }) }}</button>
    </header>
    <div class="tiles">
      <FolderTile v-for="g in s.title && !open.has(s.key) ? s.tiles.slice(0, FIRST) : s.tiles" :key="g.value" :to="g.to" :label="g.name" :count="g.count" :cover="g.cover" :drawing="g.drawing" />
    </div>
  </section>
</template>

<style scoped>
.jump { display: flex; gap: 0.3rem 1.1rem; flex-wrap: wrap; margin: 0 0 0.4rem; font-size: 0.9rem; }
.jump a { padding: 0.25rem 0; }
.family { scroll-margin-top: 4.5rem; }
.family header { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; margin: 1.6rem 0 0.7rem; }
.family h2 { margin: 0; font-size: 1.2rem; }
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 0.9rem; }
@media (max-width: 820px) { .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.6rem; } }
</style>
