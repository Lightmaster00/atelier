<script setup lang="ts">
/** Entrance of the library: one wall of licenses, or of creators, the fullest first. */
interface Group { value: string; label: string | null; count: number; universe: string; cover: string | null; drawing: string | null }
const props = defineProps<{ by: "license" | "creator"; category: string; universe: string; state: string; nsfw: boolean; alpha: boolean }>()
const { t } = useI18n()
const { nobody } = useLibraryNames()
const NONE = "__none__"
const PAGE = 48

const all = ref<Group[]>([])
const loading = ref(true)
const error = ref("")
const shown = ref(PAGE)
let request = 0
async function load() {
  const mine = ++request
  loading.value = true
  error.value = ""
  try {
    const query = { by: props.by, nsfw: props.nsfw ? "show" : "hide", ...(props.category ? { category: props.category } : {}), ...(props.universe ? { universe: props.universe } : {}), ...(props.state ? { state: props.state } : {}) }
    const res = await $fetch<{ groups: Group[] }>("/api/browse", { query })
    if (mine === request) { all.value = res.groups; shown.value = PAGE }
  } catch (err: any) {
    if (mine === request) error.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    if (mine === request) loading.value = false
  }
}
watch(() => [props.by, props.category, props.universe, props.state, props.nsfw], load, { immediate: true })

const tiles = computed(() => {
  const key = props.by
  const list = all.value.map((g) => {
    const empty = key === "creator" ? nobody(g.value) : !g.value
    const name = empty ? t(key === "creator" ? "browse.unknownCreator" : "browse.noLicense") : g.value === "Original" && key === "license" ? t("universe.original") : g.value
    return { ...g, name, empty, to: { query: { ...(props.category ? { category: props.category } : {}), ...(props.nsfw ? { nsfw: "show" } : {}), ...(props.state ? { state: props.state } : {}), [key]: empty ? NONE : g.value } } }
  })
  // What nobody could name comes last.
  return list.sort((a, b) => Number(a.empty) - Number(b.empty) || (props.alpha ? a.name.localeCompare(b.name, undefined, { numeric: true }) : 0))
})
</script>

<template>
  <p v-if="error" class="panel bad">{{ error }}</p>
  <p v-else-if="loading && !all.length" class="muted">{{ t("common.loading") }}</p>
  <div v-else-if="!all.length" class="blank">{{ t("index.empty") }}</div>
  <template v-else>
    <div class="tiles"><FolderTile v-for="g in tiles.slice(0, shown)" :key="g.value" :to="g.to" :label="g.name" :count="g.count" :cover="g.cover" :drawing="g.drawing" /></div>
    <p v-if="shown < tiles.length" class="more"><button @click="shown += PAGE">{{ t("index.more", { shown, total: tiles.length }) }}</button></p>
  </template>
</template>

<style scoped>
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr)); gap: 1rem; }
.more { text-align: center; margin-top: 1.8rem; }

</style>
