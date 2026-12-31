<script setup lang="ts">
/** Search from anywhere: models, licenses, creators and pages. */
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const router = useRouter()
const q = ref("")
const at = ref(0)
const box = ref<HTMLDialogElement | null>(null)
interface Hit { key: string; label: string; note?: string; to: any; cover?: string | null; drawing?: string | null }
interface Facet { value: string; count: number }
const facets = ref<{ licenses: Facet[]; creators: Facet[] } | null>(null)
const models = ref<Hit[]>([])
const total = ref(0)

const plain = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
const matches = (list: Facet[] | undefined) => {
  const w = plain(q.value.trim())
  if (!w) return []
  return (list ?? []).filter((f) => f.value !== "Inconnu" && plain(f.value).includes(w)).sort((a, b) => Number(plain(b.value).startsWith(w)) - Number(plain(a.value).startsWith(w)) || b.count - a.count).slice(0, 4)
}
const PAGES = [["/", "nav.library"], ["/choisir", "nav.choose"], ["/a-imprimer", "nav.printQueue"], ["/historique", "nav.history"], ["/materiaux", "nav.materials"], ["/imprimantes", "nav.printers"], ["/identifier", "nav.identify"], ["/a-nettoyer", "nav.cleanup"], ["/reglages", "nav.settings"]] as const
const sections = computed(() => [
  { title: t("filter.license"), hits: matches(facets.value?.licenses).map((f): Hit => ({ key: `l${f.value}`, label: f.value, note: f.count.toLocaleString(), to: { path: "/", query: { license: f.value } } })) },
  { title: t("filter.creator"), hits: matches(facets.value?.creators).map((f): Hit => ({ key: `c${f.value}`, label: f.value, note: f.count.toLocaleString(), to: { path: "/", query: { creator: f.value } } })) },
  { title: t("palette.models"), hits: q.value.trim() && total.value > models.value.length ? [...models.value, { key: "all", label: t("palette.all", { n: total.value.toLocaleString() }), to: { path: "/", query: { q: q.value.trim() } } }] : models.value },
  { title: t("palette.pages"), hits: PAGES.filter(([, l]) => plain(t(l)).includes(plain(q.value.trim()))).map(([to, l]): Hit => ({ key: to, label: t(l), to })) },
].filter((s) => s.hits.length))
const flat = computed(() => sections.value.flatMap((s) => s.hits))
watch(flat, () => { if (at.value >= flat.value.length) at.value = 0 })

let timer: ReturnType<typeof setTimeout>, request = 0
watch(q, () => {
  at.value = 0
  clearTimeout(timer)
  timer = setTimeout(async () => {
    const mine = ++request, word = q.value.trim()
    if (!word) { models.value = []; total.value = 0; return }
    const res = await $fetch.raw<any[]>("/api/models", { params: { q: word, limit: 6, nsfw: "hide" } }).catch(() => null)
    if (mine !== request || !res) return
    total.value = Number(res.headers.get("x-total-count") ?? 0)
    models.value = (res._data ?? []).map((m) => ({ key: `m${m.id}`, label: m.name, note: m.license ?? "", to: `/models/${m.id}`, cover: m.cover_url, drawing: m.render_url }))
  }, 160)
})
onBeforeUnmount(() => clearTimeout(timer))
function go(h: Hit | undefined) { if (h) { router.push(h.to); emit("close") } }
function keys(e: KeyboardEvent) {
  const n = flat.value.length
  if (e.key === "Escape") { e.preventDefault(); emit("close"); return }
  if (e.key === "ArrowDown" && n) { e.preventDefault(); at.value = (at.value + 1) % n }
  else if (e.key === "ArrowUp" && n) { e.preventDefault(); at.value = (at.value - 1 + n) % n }
  else if (e.key === "Enter") { e.preventDefault(); go(flat.value[at.value]) }
  nextTick(() => box.value?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }))
}
onMounted(async () => {
  box.value?.showModal()
  facets.value = await $fetch<{ licenses: Facet[]; creators: Facet[] }>("/api/facets").catch(() => null)
})
</script>

<template>
  <dialog ref="box" :aria-label="t('palette.open')" @close="emit('close')" @click.self="emit('close')">
    <div class="in">
      <input v-model="q" type="search" role="combobox" aria-expanded="true" aria-controls="hits" :placeholder="t('palette.placeholder')" :aria-label="t('palette.open')" autofocus @keydown="keys" />
      <div id="hits" role="listbox" :aria-label="t('palette.open')">
        <section v-for="s in sections" :key="s.title">
          <p>{{ s.title }}</p>
          <button v-for="h in s.hits" :key="h.key" role="option" tabindex="-1" :aria-selected="flat[at] === h" @mousemove="at = flat.indexOf(h)" @click="go(h)">
            <ModelPicture v-if="h.cover !== undefined" :cover="h.cover" :drawing="h.drawing" :seed="h.key.slice(1)" />
            <span>{{ h.label }}</span><span v-if="h.note" class="muted small">{{ h.note }}</span>
          </button>
        </section>
        <p v-if="!flat.length" class="none">{{ t("index.noMatch") }}</p>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
dialog { width: min(40rem, calc(100vw - 1.6rem)); margin: 10vh auto auto; padding: 0; border: 0; border-radius: var(--r-l); background: var(--panel); color: var(--text); box-shadow: 0 24px 60px rgb(0 0 0 / 0.28); }
dialog::backdrop { background: var(--veil); }
input { width: 100%; border: 0; border-bottom: 1px solid var(--border); border-radius: 0; padding: 1rem 1.1rem; font-size: 1.1rem; background: none; outline: none; }
#hits { max-height: 60vh; overflow-y: auto; padding: 0.5rem; }
section p { margin: 0.5rem 0.6rem 0.2rem; font-size: 0.82rem; color: var(--muted); }
section button { display: flex; align-items: center; gap: 0.7rem; width: 100%; border: 0; background: none; text-align: left; padding: 0.45rem 0.6rem; }
section button[aria-selected="true"] { background: var(--accent-soft); }
section button .muted { margin-left: auto; white-space: nowrap; }
section .picture { width: 2.2rem; border-radius: var(--r-s); flex: none; }
.none { padding: 0.6rem; color: var(--muted); }
</style>
