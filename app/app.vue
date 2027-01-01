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
/** Three places; the pages of a place are tabs at the top of each. */
const LIBRARY: Link[] = [{ to: "/", label: "nav.library", icon: "library" }]
const PRINTING: Link[] = [{ to: "/a-imprimer", label: "nav.printQueue", icon: "queue" }, { to: "/choisir", label: "nav.choose", icon: "heart" }, { to: "/historique", label: "nav.history", icon: "history" }, { to: "/materiaux", label: "nav.materials", icon: "spool" }, { to: "/imprimantes", label: "nav.printers", icon: "printer" }]
const ARRIVALS: Link[] = [{ to: "/identifier", label: "nav.identify", icon: "tag" }, { to: "/files", label: "nav.add", icon: "add" }, { to: "/a-nettoyer", label: "nav.cleanup", icon: "broom" }, { to: "/rangement", label: "nav.organize", icon: "inbox" }]
const places = computed(() => [
  { label: "nav.library", icon: "library", links: LIBRARY, n: 0 },
  { label: "nav.printing", icon: "printer", links: PRINTING, n: counts.value?.queue ?? 0 },
  { label: "nav.arrivals", icon: "inbox", links: ARRIVALS, n: (counts.value?.waiting ?? 0) + (counts.value?.drops ?? 0) },
])
const inside = (links: Link[]) => links.some((l) => l.to === route.path) || (links === LIBRARY && route.path.startsWith("/models/"))
const tabs = computed(() => places.value.find((p) => p.links.length > 1 && inside(p.links))?.links ?? null)
const count = (to: string) => ({ "/identifier": counts.value?.waiting, "/files": counts.value?.drops, "/a-imprimer": counts.value?.queue, "/choisir": counts.value?.shortlist })[to] || 0
const ground = useGround()
</script>

<template>
  <NuxtPage v-if="bare" />
  <div v-else id="shell" :class="{ over: ground }" :style="ground ? { '--ground': ground } : undefined">
    <header id="bar">
      <NuxtLink to="/" class="brand"><AppLogo />Atelier</NuxtLink>
      <nav :aria-label="t('nav.main')">
        <NuxtLink v-for="p in places" :key="p.label" :to="p.links[0]!.to" :class="{ on: inside(p.links) }" :aria-current="inside(p.links) ? 'page' : undefined">
          <AppIcon :name="(p.icon as any)" :size="22" /><span>{{ t(p.label) }}</span><span v-if="p.n" class="n num">{{ p.n.toLocaleString() }}</span>
        </NuxtLink>
      </nav>
      <p v-if="activity" class="busy" role="status">
        <span>{{ t(`activity.${activity.what}`) }}</span>
        <template v-if="activity.total"><span class="num">{{ Math.min(99, Math.floor(100 * (activity.done ?? 0) / activity.total)) }} %</span><progress :value="activity.done ?? 0" :max="activity.total" /></template>
      </p>
      <button class="seek" :aria-label="t('palette.open')" @click="palette = true"><AppIcon name="find" /><span>{{ t("palette.placeholder") }}</span></button>
      <NuxtLink to="/files" class="round" :aria-label="t('nav.add')" :title="t('nav.add')"><AppIcon name="add" :size="20" /></NuxtLink>
      <div class="menu" @focusout="(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) drawer = false }">
        <button class="round" :aria-label="t('nav.more')" :title="t('nav.more')" :aria-expanded="drawer" @click="drawer = !drawer"><AppIcon name="settings" :size="20" /></button>
        <div v-if="drawer" class="sheet">
          <NuxtLink to="/reglages">{{ t("nav.settings") }}</NuxtLink>
          <button @click="cycleTheme">{{ t(`theme.${theme}`) }}</button>
          <button @click="setLocale(locale === 'fr' ? 'en' : 'fr')">{{ locale === "fr" ? "English" : "Français" }}</button>
          <button v-if="user" @click="logout">{{ t("auth.logout") }} <span class="muted">{{ user.username }}</span></button>
        </div>
      </div>
    </header>
    <div id="content">
      <nav v-if="tabs" class="tabs" :aria-label="t('nav.section')"><NuxtLink v-for="s in tabs" :key="s.to" :to="s.to" :aria-current="route.path === s.to ? 'page' : undefined">{{ t(s.label) }} <span v-if="count(s.to)" class="num">{{ count(s.to).toLocaleString() }}</span></NuxtLink></nav>
      <NuxtPage />
    </div>
    <div v-if="dragging && route.path !== '/files'" class="landing"><strong>{{ t("drop.anywhere") }}</strong></div>
    <SearchPalette v-if="palette" @close="palette = false" />
  </div>
</template>

<style scoped>
#shell { min-height: 100vh; }
#bar { position: relative; z-index: 20; display: flex; align-items: center; gap: 0.7rem; padding: 1.1rem 3rem; background: var(--ground, transparent); --soft: var(--panel-2); }
.over #bar { color: #fff; --logo: #fff; --logo-hot: #ff8757; --soft: rgb(0 0 0 / 0.38); }
.brand { display: inline-flex; align-items: center; gap: 0.6rem; font-size: 1.65rem; font-weight: 800; letter-spacing: -0.045em; margin-right: 1.4rem; }
.brand:hover, #bar a:hover { text-decoration: none; }
#bar nav { display: flex; gap: 1.7rem; margin-right: auto; }
#bar nav a { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 2.75rem; font-size: 1.08rem; font-weight: 600; border-block: 3px solid transparent; }
#bar nav a:hover, #bar nav a.on { border-bottom-color: currentColor; }
#bar nav svg { display: none; }
.n { padding: 0.05rem 0.55rem; border-radius: 99px; background: var(--text); color: var(--bg); font-size: 0.85rem; }
.over .n { background: #fff; color: var(--ground); }
.seek { display: flex; align-items: center; gap: 0.6rem; width: min(19rem, 24vw); min-height: 2.9rem; padding: 0 1.1rem; border: 0; background: var(--soft); color: inherit; }
.seek span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; opacity: 0.85; }
.round { display: grid; place-items: center; width: 2.9rem; height: 2.9rem; flex: none; padding: 0; border: 0; border-radius: 99px; background: var(--soft); color: inherit; }
.menu { position: relative; }
.sheet { position: absolute; right: 0; top: calc(100% + 0.5rem); min-width: 15rem; padding: 0.5rem; border-radius: var(--r-l); background: var(--panel); color: var(--text); box-shadow: 0 18px 50px rgb(0 0 0 / 0.35); }
.sheet a, .sheet button { display: block; width: 100%; padding: 0.7rem 0.9rem; border: 0; border-radius: var(--r-m); background: none; color: inherit; text-align: left; font-weight: 500; }
.sheet a:hover, .sheet button:hover { background: var(--panel-2); }
.busy { display: grid; grid-template-columns: auto auto; gap: 0.25rem 0.7rem; margin: 0 0.6rem 0 0; font-size: 0.9rem; }
.busy progress { grid-column: 1 / -1; width: 100%; height: 4px; border: 0; border-radius: 99px; overflow: hidden; background: var(--soft); }
.busy progress::-webkit-progress-bar { background: var(--soft); }
.busy progress::-webkit-progress-value { background: currentColor; }
.busy progress::-moz-progress-bar { background: currentColor; }
#bar :focus-visible { outline-color: currentColor; }
.tabs { display: flex; gap: 0 2rem; max-width: 1800px; margin: 0.8rem auto 0; padding: 0 3rem; overflow-x: auto; scrollbar-width: none; }
.tabs a { color: var(--muted); white-space: nowrap; font-size: 2rem; font-weight: 800; letter-spacing: -0.04em; line-height: 1.3; }
.tabs .num { font-size: 1rem; letter-spacing: 0; font-weight: 600; vertical-align: 0.7em; }
.tabs a:hover { color: var(--text); text-decoration: none; }
.tabs a[aria-current] { color: var(--text); }
/* The tab already names the page. */
.tabs + :deep(main) > h1, .tabs + :deep(main) > .head > h1, .tabs + :deep(main) > header > h1 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.landing { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; background: var(--veil); pointer-events: none; }
.landing strong { padding: 1.6rem 2.4rem; border-radius: var(--r-l); background: var(--panel); border: 3px dashed var(--text); font-size: 1.4rem; }
@media (max-width: 1150px) { .busy { display: none; } }
@media (max-width: 900px) {
  #bar { padding: 0.8rem 1.1rem; gap: 0.5rem; }
  .brand { margin-right: auto; }
  .seek { width: 2.9rem; padding: 0; justify-content: center; } .seek span { display: none; }
  /* The three places stay under the thumb. */
  #bar nav { position: fixed; z-index: 30; inset: auto 0 0; margin: 0; gap: 0; justify-content: space-around; padding: 0.3rem 0.5rem calc(0.3rem + env(safe-area-inset-bottom)); background: var(--panel); color: var(--text); border-top: 1px solid var(--border); }
  #bar nav a { position: relative; flex: 1; flex-direction: column; justify-content: center; gap: 0.15rem; min-height: 3.2rem; border: 0; font-size: 0.85rem; color: var(--muted); }
  #bar nav a.on { color: var(--text); }
  #bar nav svg { display: block; }
  .n { position: absolute; top: 0; left: 54%; background: var(--text) !important; color: var(--bg) !important; font-size: 0.72rem; padding: 0 0.4rem; }
  .tabs { padding: 0 1.1rem; gap: 0 1.2rem; } .tabs a { font-size: 1.5rem; }
}
</style>
