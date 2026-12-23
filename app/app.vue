<script setup lang="ts">
// Coquille globale : navigation, session, styles.
const router = useRouter()
const route = useRoute()
const user = ref<{ username: string; role: string } | null>(null)
const { t, locale, setLocale, initLocale } = useI18n()

onMounted(async () => {
  initLocale()
  initTheme()
  try {
    user.value = await $fetch("/api/auth/me")
    // Guided setup: first launch → Setup page until
    // the library is not scanned or no printer exists yet.
    if (route.path === "/") {
      const s = await $fetch<{ library_configured: boolean; models_count: number; printers_count: number; last_scan: string | null }>("/api/setup/status").catch(() => null)
      if (s && (!s.library_configured || (!s.last_scan && s.models_count === 0) || s.printers_count === 0)) {
        router.push("/demarrage")
      }
    }
  } catch {
    if (route.path !== "/login") router.push("/login")
  }
})

async function logout() {
  await $fetch("/api/auth/logout", { method: "POST" }).catch(() => {})
  user.value = null
  router.push("/login")
}

// Five places instead of eight: related pages share an entry and show tabs.
const SECTIONS = [
  { label: "nav.library", pages: [["/", "nav.library"]] },
  { label: "nav.choose", pages: [["/choisir", "nav.choose"]] },
  { label: "nav.prints", pages: [["/a-imprimer", "nav.printQueue"], ["/historique", "nav.history"]] },
  { label: "nav.workshop", pages: [["/materiaux", "nav.materials"], ["/imprimantes", "nav.printers"]] },
  { label: "nav.cleanup", pages: [["/a-nettoyer", "nav.cleanup"], ["/identifier", "nav.identify"], ["/files", "nav.queues"]] },
] as const
const current = computed(() =>
  route.path.startsWith("/models/") ? SECTIONS[0] : SECTIONS.find((s) => s.pages.some(([to]) => to === route.path)) ?? null)

const { theme, cycleTheme, initTheme } = useTheme()
</script>

<template>
  <div id="app-shell">
    <header v-if="route.path !== '/login'" id="topbar">
      <NuxtLink to="/" class="brand">Atelier</NuxtLink>
      <nav :aria-label="t('nav.main')">
        <NuxtLink v-for="s in SECTIONS" :key="s.label" :to="s.pages[0][0]" :class="{ on: current === s }" :aria-current="current === s ? 'page' : undefined">{{ t(s.label) }}</NuxtLink>
      </nav>
      <div class="tools">
        <button class="ghost" :title="t(`theme.${theme}`)" :aria-label="t(`theme.${theme}`)" @click="cycleTheme">
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" style="display: block">
            <circle cx="9" cy="9" r="6.5" :fill="theme === 'dark' ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.6" />
            <path v-if="theme === 'auto'" d="M9 2.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" />
          </svg>
        </button>
        <button class="ghost" :aria-label="t('lang.switch')" @click="setLocale(locale === 'fr' ? 'en' : 'fr')">{{ locale === "fr" ? "FR" : "EN" }}</button>
        <template v-if="user">
          <NuxtLink to="/reglages" class="ghost" :class="{ on: route.path === '/reglages' }">{{ t("nav.settings") }}</NuxtLink>
          <button class="ghost" :title="user.username" @click="logout">{{ t("auth.logout") }}</button>
        </template>
      </div>
    </header>
    <nav v-if="current && current.pages.length > 1" class="subnav" :aria-label="t(current.label)">
      <NuxtLink v-for="[to, label] in current.pages" :key="to" :to="to">{{ t(label) }}</NuxtLink>
    </nav>
    <NuxtPage />
  </div>
</template>

<style>
:root {
  color-scheme: light;
  --bg: #f4f2ed; --panel: #ffffff; --panel-2: #ebe8e0; --text: #24221e; --muted: #67625a; --border: #dbd6cb;
  --accent: #b84e0a; --on-accent: #ffffff; --accent-soft: #fbe6d6;
  --ok: #2b7a4b; --warn: #8f5f00; --bad: #b83232;
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #161719; --panel: #1f2124; --panel-2: #2a2d31; --text: #edebe6; --muted: #a5a199; --border: #373b40;
  --accent: #f3954a; --on-accent: #1d1207; --accent-soft: #3d2816;
  --ok: #62c088; --warn: #e5b04f; --bad: #ee7b7b;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 15px; line-height: 1.45; }
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
#topbar { display: flex; align-items: center; gap: 1.4rem; padding: 0 1.2rem; min-height: 3.5rem; background: var(--panel); border-bottom: 1px solid var(--border); position: sticky; top: 0; z-index: 10; }
#topbar .brand { font-weight: 750; font-size: 1.15rem; letter-spacing: -0.02em; color: var(--text); text-decoration: none; }
#topbar nav { display: flex; gap: 0.2rem; align-self: stretch; }
#topbar nav a { display: flex; align-items: center; padding: 0 0.8rem; color: var(--muted); border-bottom: 2px solid transparent; border-top: 2px solid transparent; text-decoration: none; white-space: nowrap; }
#topbar nav a:hover, #topbar nav a.on { color: var(--text); }
#topbar nav a.on { border-bottom-color: var(--accent); font-weight: 600; }
.tools { margin-left: auto; display: flex; align-items: center; }
.ghost { background: transparent; border-color: transparent; color: var(--muted); padding: 0.4rem 0.6rem; border-radius: 6px; white-space: nowrap; }
.ghost:hover, .ghost.on { color: var(--text); background: var(--panel-2); text-decoration: none; }
.subnav { display: flex; gap: 0.4rem; max-width: 1360px; margin: 0 auto; padding: 1rem 1.2rem 0; }
.subnav a { padding: 0.35rem 0.8rem; border-radius: 6px; color: var(--muted); text-decoration: none; }
.subnav a.router-link-exact-active { background: var(--panel-2); color: var(--text); font-weight: 600; }
main, .page { max-width: 1360px; margin: 0 auto; padding: 1.2rem; }
h1 { font-size: 1.55rem; line-height: 1.2; letter-spacing: -0.015em; margin: 0.4rem 0 1rem; }
h2 { font-size: 1.1rem; margin: 1.2rem 0 0.6rem; }
input, select, textarea, button { font: inherit; color: var(--text); background: var(--panel); border: 1px solid var(--border); border-radius: 6px; padding: 0.45rem 0.7rem; }
input[type="checkbox"], input[type="radio"], input[type="range"] { accent-color: var(--accent); padding: 0; }
button { cursor: pointer; }
button:hover:not(:disabled) { border-color: var(--muted); }
button:disabled { opacity: 0.5; cursor: default; }
button.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 600; }
button.danger { border-color: var(--bad); color: var(--bad); background: transparent; }
.panel { background: var(--panel); border: 1px solid var(--border); border-radius: 8px; padding: 1rem; margin: 0 0 1rem; }
.muted { color: var(--muted); }
.small { font-size: 0.85rem; }
.badge { display: inline-block; padding: 0.1rem 0.5rem; border-radius: 4px; background: var(--panel-2); font-size: 0.8rem; color: var(--muted); border: 0; }
a.badge:hover { color: var(--text); }
.badge.ok { color: var(--ok); }
.badge.warn { color: var(--warn); }
.badge.bad { color: var(--bad); }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th { font-size: 0.8rem; font-weight: 600; color: var(--muted); }
th, td { text-align: left; padding: 0.45rem 0.6rem; border-bottom: 1px solid var(--border); }
tbody tr:last-child td { border-bottom: 0; }
.grid-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 1rem; }
@media (max-width: 820px) {
  #topbar { flex-wrap: wrap; gap: 0 0.6rem; padding: 0.4rem 0.8rem 0; }
  #topbar nav { order: 3; width: 100%; overflow-x: auto; min-height: 2.6rem; }
  main, .page { padding: 0.8rem; }
  .grid-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.6rem; }
  .panel { overflow-x: auto; }
}
@media (prefers-reduced-motion: no-preference) { a, button { transition: color 0.12s, background-color 0.12s, border-color 0.12s; } }
</style>
