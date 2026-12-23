<script setup lang="ts">
// Coquille globale : navigation, session, styles.
const router = useRouter()
const route = useRoute()
const user = ref<{ username: string; role: string } | null>(null)
const { t, locale, setLocale, initLocale } = useI18n()

onMounted(async () => {
  initLocale()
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
</script>

<template>
  <div id="app-shell">
    <header v-if="route.path !== '/login'" id="topbar">
      <NuxtLink to="/" class="brand">Atelier</NuxtLink>
      <nav>
        <NuxtLink to="/">{{ t("nav.library") }}</NuxtLink>
        <NuxtLink to="/materiaux">{{ t("nav.materials") }}</NuxtLink>
        <NuxtLink to="/imprimantes">{{ t("nav.printers") }}</NuxtLink>
        <NuxtLink to="/a-imprimer">{{ t("nav.printQueue") }}</NuxtLink>
        <NuxtLink to="/historique">{{ t("nav.history") }}</NuxtLink>
        <NuxtLink to="/a-nettoyer">{{ t("nav.cleanup") }}</NuxtLink>
        <NuxtLink to="/files">{{ t("nav.queues") }}</NuxtLink>
        <NuxtLink to="/reglages">{{ t("nav.settings") }}</NuxtLink>
      </nav>
      <div style="margin-left: auto; display: flex; gap: 0.6rem; align-items: center">
        <span class="lang-switch" role="group" :aria-label="t('lang.switch')">
          <button class="small" :class="{ active: locale === 'fr' }" @click="setLocale('fr')">FR</button>
          <button class="small" :class="{ active: locale === 'en' }" @click="setLocale('en')">EN</button>
        </span>
        <template v-if="user">
          <span class="small muted">{{ user.username }}<template v-if="user.role === 'admin'"> {{ t("auth.adminSuffix") }}</template></span>
          <button class="small" @click="logout">{{ t("auth.logout") }}</button>
        </template>
      </div>
    </header>
    <NuxtPage />
  </div>
</template>

<style>
:root {
  --bg: #14161a;
  --panel: #1e2128;
  --panel-2: #262a33;
  --text: #e8eaf0;
  --muted: #9aa1b0;
  --accent: #6ea8fe;
  --ok: #4caf7d;
  --warn: #e0a63c;
  --bad: #e05c5c;
  --border: #323844;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font-family: system-ui, -apple-system, sans-serif; font-size: 15px; }
a { color: var(--accent); text-decoration: none; }
#topbar { display: flex; align-items: center; gap: 1.5rem; padding: 0.7rem 1.2rem; background: var(--panel); border-bottom: 1px solid var(--border); position: sticky; top: 0; z-index: 10; }
#topbar .brand { font-weight: 700; font-size: 1.1rem; color: var(--text); }
#topbar nav { display: flex; gap: 1rem; flex-wrap: wrap; }
#topbar nav a { color: var(--muted); padding: 0.3rem 0.6rem; border-radius: 6px; }
#topbar nav a.router-link-active { color: var(--text); background: var(--panel-2); }
main, .page { max-width: 1200px; margin: 0 auto; padding: 1.2rem; }
h1 { font-size: 1.4rem; margin: 0.4rem 0 1rem; }
h2 { font-size: 1.1rem; margin: 1.2rem 0 0.6rem; }
input, select, textarea, button { font: inherit; color: var(--text); background: var(--panel-2); border: 1px solid var(--border); border-radius: 8px; padding: 0.45rem 0.7rem; }
button { cursor: pointer; }
button.primary { background: var(--accent); border-color: var(--accent); color: #10131a; font-weight: 600; }
button.danger { border-color: var(--bad); color: var(--bad); background: transparent; }
input:focus, select:focus, textarea:focus { outline: 1px solid var(--accent); }
.panel { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 1rem; margin-bottom: 1rem; }
.muted { color: var(--muted); }
.small { font-size: 0.85rem; }
.badge { display: inline-block; padding: 0.15rem 0.55rem; border-radius: 99px; background: var(--panel-2); border: 1px solid var(--border); font-size: 0.78rem; color: var(--muted); }
.badge.ok { color: var(--ok); border-color: var(--ok); }
.badge.warn { color: var(--warn); border-color: var(--warn); }
.badge.bad { color: var(--bad); border-color: var(--bad); }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 0.4rem 0.6rem; border-bottom: 1px solid var(--border); }
.grid-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 0.9rem; }
.lang-switch { display: inline-flex; gap: 2px; }
.lang-switch button { padding: 0.25rem 0.5rem; color: var(--muted); background: transparent; border-color: transparent; }
.lang-switch button.active { color: var(--text); background: var(--panel-2); border-color: var(--border); }
@media (max-width: 640px) { .grid-cards { grid-template-columns: 1fr; } #topbar { flex-wrap: wrap; } }
</style>