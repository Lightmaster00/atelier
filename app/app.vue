<script setup lang="ts">
const router = useRouter()
const route = useRoute()
const user = ref<{ username: string; role: string } | null>(null)
const { t, locale, setLocale, initLocale } = useI18n()
const { theme, cycleTheme, initTheme } = useTheme()
const { counts, activity, refresh } = useOverview()
const { categoryName } = useLibraryNames()
const drawer = ref(false) // small screens
const palette = ref(false)
const { addTransfer } = useDrops()

// 3D files dropped on any page.
const dragging = ref(false)
let leave: ReturnType<typeof setTimeout> | undefined
const carriesFiles = (e: DragEvent) => !!user.value && !!e.dataTransfer?.types.includes("Files")
function dragOver(e: DragEvent) {
  if (!carriesFiles(e)) return
  e.preventDefault()
  dragging.value = true
  clearTimeout(leave)
  leave = setTimeout(() => { dragging.value = false }, 300) // no reliable event when the pointer leaves the window
}
function dropped(e: DragEvent) {
  dragging.value = false
  if (e.defaultPrevented || !carriesFiles(e)) return
  e.preventDefault()
  addTransfer(e.dataTransfer!)
  if (route.path !== "/files") router.push("/files")
}

const bare = computed(() => route.path === "/login")
async function open() {
  try {
    user.value = await $fetch("/api/auth/me")
    refresh()
    // First launch: the setup page, until the library is scanned. A printer can wait: browsing does not need one.
    if (route.path === "/") {
      const s = await $fetch<{ library_configured: boolean; models_count: number; last_scan: string | null }>("/api/setup/status").catch(() => null)
      if (s && (!s.library_configured || (!s.last_scan && s.models_count === 0))) router.push("/demarrage")
    }
  } catch {
    if (!bare.value) router.push("/login")
  }
}
function keys(e: KeyboardEvent) {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)
  if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) { if (user.value) { e.preventDefault(); palette.value = true } }
  if (e.key === "Escape") drawer.value = false
}
onMounted(() => { initLocale(); initTheme(); open(); addEventListener("keydown", keys); addEventListener("dragover", dragOver); addEventListener("drop", dropped) })
onBeforeUnmount(() => { removeEventListener("keydown", keys); removeEventListener("dragover", dragOver); removeEventListener("drop", dropped) })
// What the robot does shows while it lasts, on a page someone looks at.
let beat: ReturnType<typeof setInterval> | undefined
onMounted(() => { beat = setInterval(() => { if (user.value && document.visibilityState === "visible") refresh() }, 15_000) })
onBeforeUnmount(() => clearInterval(beat))
watch(() => route.path, (to, from) => { if (from === "/login") open(); else if (user.value) refresh() })
watch(() => route.fullPath, () => { drawer.value = false })

async function logout() {
  await $fetch("/api/auth/logout", { method: "POST" }).catch(() => {})
  user.value = null
  router.push("/login")
}

type Link = { to: string; label: string; icon: string; n?: number }
/** Pages that belong together: one entry in the menu, tabs at the top of each. */
const SETS = [
  [{ to: "/materiaux", label: "nav.materials" }, { to: "/imprimantes", label: "nav.printers" }, { to: "/historique", label: "nav.history" }],
  [{ to: "/identifier", label: "nav.identify" }, { to: "/a-nettoyer", label: "nav.cleanup" }, { to: "/rangement", label: "nav.organize" }],
]
const tabs = computed(() => SETS.find((set) => set.some((s) => s.to === route.path)) ?? null)
const groups = computed<Array<{ title: string; links: Link[] }>>(() => [
  { title: "", links: [{ to: "/", label: "nav.library", icon: "library", n: counts.value?.models }] },
  { title: "", links: [
    { to: "/identifier", label: "nav.identify", icon: "tag", n: counts.value?.waiting },
  ] },
  { title: "", links: [
    { to: "/choisir", label: "nav.choose", icon: "heart", n: counts.value?.shortlist },
    { to: "/a-imprimer", label: "nav.printQueue", icon: "queue", n: counts.value?.queue },
    { to: "/materiaux", label: "nav.workshop", icon: "spool" },
  ] },
])
const here = (to: string) => (to === "/" ? route.path === "/" || route.path.startsWith("/models/") : route.path === to || !!tabs.value && tabs.value[0]!.to === to)
const category = computed(() => (route.path === "/" && typeof route.query.category === "string" ? route.query.category : null))
</script>

<template>
  <NuxtPage v-if="bare" />
  <div v-else id="shell">
    <header class="phone">
      <button :aria-label="t('nav.main')" :aria-expanded="drawer" @click="drawer = !drawer"><AppIcon name="menu" :size="22" /></button>
      <NuxtLink to="/" class="brand">Atelier</NuxtLink>
      <button :aria-label="t('palette.open')" @click="palette = true"><AppIcon name="find" :size="22" /></button>
    </header>
    <div v-if="drawer" class="veil" @click="drawer = false" />
    <aside id="side" class="rail" :class="{ open: drawer }">
      <NuxtLink to="/" class="brand wide">Atelier</NuxtLink>
      <NuxtLink to="/files" class="give" :class="{ on: route.path === '/files' }" :aria-current="route.path === '/files' ? 'page' : undefined"><AppIcon name="add" /> <span>{{ t("nav.add") }}</span> <span v-if="counts?.drops" class="num">{{ counts.drops }}</span></NuxtLink>
      <nav :aria-label="t('nav.main')">
        <div v-for="(g, i) in groups" :key="i" class="group">
          <p v-if="g.title">{{ t(g.title) }}</p>
          <template v-for="l in g.links" :key="l.to">
            <NuxtLink :to="l.to" :class="{ on: here(l.to) && !(l.to === '/' && category) }" :aria-current="here(l.to) ? 'page' : undefined">
              <AppIcon :name="(l.icon as any)" /> <span>{{ t(l.label) }}</span> <span v-if="l.n" class="num">{{ l.n.toLocaleString() }}</span>
            </NuxtLink>
            <template v-if="l.to === '/' && counts && counts.categories.length > 1">
              <NuxtLink v-for="c in counts.categories" :key="c.value" class="sub" :to="{ path: '/', query: { category: c.value } }" :class="{ on: category === c.value }">
                <span>{{ categoryName(c.value) }}</span> <span class="num">{{ c.count.toLocaleString() }}</span>
              </NuxtLink>
            </template>
          </template>
        </div>
      </nav>
      <div class="foot">
        <p v-if="activity" class="busy" role="status">
          <span>{{ t(`activity.${activity.what}`) }}</span>
          <template v-if="activity.total"><span class="num">{{ Math.min(99, Math.floor(100 * (activity.done ?? 0) / activity.total)) }} %</span><progress :value="activity.done ?? 0" :max="activity.total" /></template>
        </p>
        <NuxtLink to="/reglages" :class="{ on: route.path === '/reglages' }"><AppIcon name="settings" /> <span>{{ t("nav.settings") }}</span></NuxtLink>
        <div class="tools">
          <button :title="t(`theme.${theme}`)" :aria-label="t(`theme.${theme}`)" @click="cycleTheme">
            <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="6.5" :fill="theme === 'dark' ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.6" /><path v-if="theme === 'auto'" d="M9 2.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" /></svg>
          </button>
          <button :aria-label="t('lang.switch')" @click="setLocale(locale === 'fr' ? 'en' : 'fr')">{{ locale === "fr" ? "FR" : "EN" }}</button>
          <button v-if="user" class="out" :title="user.username" @click="logout">{{ t("auth.logout") }}</button>
        </div>
      </div>
    </aside>
    <div id="content">
      <nav v-if="tabs" class="tabs" :aria-label="t('nav.section')"><NuxtLink v-for="s in tabs" :key="s.to" :to="s.to" :aria-current="route.path === s.to ? 'page' : undefined">{{ t(s.label) }}</NuxtLink></nav>
      <NuxtPage />
    </div>
    <div v-if="dragging && route.path !== '/files'" class="landing"><strong>{{ t("drop.anywhere") }}</strong></div>
    <SearchPalette v-if="palette" @close="palette = false" />
  </div>
</template>

<style scoped>
#shell { display: grid; grid-template-columns: var(--side) minmax(0, 1fr); min-height: 100vh; }
#side { position: sticky; top: var(--rail-gap); height: calc(100vh - 2 * var(--rail-gap)); margin: var(--rail-gap) 0 var(--rail-gap) var(--rail-gap); border-radius: var(--rail-r); background: var(--rail); color: var(--rail-text); display: flex; flex-direction: column; overflow-y: auto; padding: 1.2rem 0.8rem 0.8rem; scrollbar-width: thin; scrollbar-color: var(--rail-on) transparent; }
.brand { color: var(--rail-text); font-weight: 750; font-size: 1.35rem; letter-spacing: -0.035em; }
.brand:hover { text-decoration: none; }
.brand.wide { padding: 0.1rem 0.7rem 1.1rem; }
.give { display: flex; align-items: center; gap: 0.55rem; padding: 0.55rem 0.85rem; margin-bottom: 1.1rem; border-radius: var(--r-b); background: var(--accent); color: var(--on-accent); font-weight: 600; }
.give:hover { text-decoration: none; filter: brightness(1.08); }
.give .num { margin-left: auto; padding: 0 0.45rem; border-radius: 99px; background: var(--on-accent); color: var(--accent); font-size: 0.8rem; }
.landing { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; background: var(--veil); pointer-events: none; }
.landing strong { padding: 1.6rem 2.4rem; border-radius: var(--r-l); background: var(--panel); border: 2px dashed var(--accent); font-size: 1.25rem; }
.group { margin-bottom: 1rem; }
.group p { margin: 0 0 0.25rem; padding: 0 0.7rem; font-size: 0.82rem; color: var(--rail-muted); }
#side nav a, .foot a { position: relative; display: flex; align-items: center; gap: 0.65rem; padding: 0.45rem 0.7rem; border-radius: var(--r-b); color: var(--rail-text); }
#side nav a:hover, .foot a:hover { background: var(--rail-hover); text-decoration: none; }
#side nav a .num { margin-left: auto; color: var(--rail-muted); font-size: 0.84rem; }
#side nav a.sub { padding-block: 0.28rem; padding-left: 2.45rem; font-size: 0.92rem; color: var(--rail-muted); }
#side nav a.on, .foot a.on { background: var(--rail-on); color: var(--rail-on-text); font-weight: 600; }
#side nav a.on .num { color: inherit; opacity: 0.75; }
.tabs { display: flex; gap: 1.5rem; margin: 1.6rem 2rem 0; border-bottom: 1px solid var(--border); overflow-x: auto; scrollbar-width: none; }
.tabs a { padding: 0 0 0.7rem; border-bottom: 3px solid transparent; color: var(--muted); white-space: nowrap; font-size: 1.12rem; font-weight: 600; letter-spacing: -0.015em; }
.tabs a:hover { color: var(--text); text-decoration: none; }
.tabs a[aria-current] { color: var(--text); border-color: var(--accent); }
/* The tab already names the page. */
.tabs + :deep(main) > h1, .tabs + :deep(main) > .head > h1, .tabs + :deep(main) > header > h1 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.tabs + :deep(main) { padding-top: 1.3rem; }
.foot { margin-top: auto; padding-top: 0.8rem; }
.busy { display: grid; grid-template-columns: 1fr auto; gap: 0.3rem 0.6rem; margin: 0 0 0.6rem; padding: 0 0.7rem; font-size: 0.84rem; color: var(--rail-muted); }
.busy progress { grid-column: 1 / -1; width: 100%; height: 4px; border: 0; border-radius: 99px; overflow: hidden; background: var(--rail-field); accent-color: var(--accent); }
.busy progress::-webkit-progress-bar { background: var(--rail-field); }
.busy progress::-webkit-progress-value { background: var(--accent); }
.busy progress::-moz-progress-bar { background: var(--accent); }
.tools { display: flex; align-items: center; margin-top: 0.3rem; }
.tools button, .phone button { background: none; border: 0; color: var(--rail-muted); padding: 0.4rem 0.6rem; font-size: 0.9rem; }
.tools button:hover { color: var(--rail-text); }
.tools svg { display: block; }
.out { margin-left: auto; }
.phone { display: none; }
@media (max-width: 900px) {
  #shell { display: block; }
  .phone { display: flex; align-items: center; justify-content: space-between; position: sticky; top: 0; z-index: 20; padding: 0.3rem; background: var(--bg); }
  .phone .brand { font-size: 1.2rem; color: var(--text); }
  .phone button { color: var(--text); padding: 0.6rem; }
  #side { position: fixed; z-index: 40; left: 0; top: 0; height: 100dvh; margin: 0; border-radius: 0 var(--rail-r) var(--rail-r) 0; width: min(18rem, 84vw); transform: translateX(-102%); visibility: hidden; transition: transform 0.18s ease-out, visibility 0.18s; }
  #side.open { transform: none; visibility: visible; }
  .tabs { margin: 0.6rem 0.9rem 0; gap: 1.1rem; }
  .veil { position: fixed; inset: 0; z-index: 30; background: var(--veil); }
}
@media (prefers-reduced-motion: reduce) { #side { transition: none; } }
</style>
