<script setup lang="ts">
// Sign-in + guided setup (first launch: admin account creation).
const { t } = useI18n()

const router = useRouter()
const configured = ref<boolean | null>(null)
const form = reactive({ username: "", password: "" })
const error = ref("")

onMounted(async () => {
  try {
    const status = await $fetch<{ configured: boolean }>("/api/auth/status")
    configured.value = status.configured
  } catch (err: any) {
    error.value = err.statusMessage ?? t("login.serverUnreachable")
  }
})

async function submit() {
  error.value = ""
  try {
    if (configured.value === false) {
      await $fetch("/api/auth/setup", { method: "POST", body: { username: form.username, password: form.password } })
    } else {
      await $fetch("/api/auth/login", { method: "POST", body: { username: form.username, password: form.password } })
    }
    router.push("/")
  } catch (err: any) {
    error.value = err.statusMessage ?? t("login.signInFailed")
  }
}
</script>

<template>
  <main class="gate">
    <div class="panel">
      <h1><AppLogo :size="46" />Atelier</h1>

      <p v-if="configured === null" class="muted small">{{ t("common.loading") }}</p>

      <template v-else-if="configured === false">
        <h2 style="margin-top: 0">{{ t("login.welcome") }}</h2>
        <p class="small muted">{{ t("login.firstRunHint") }}</p>
        <form @submit.prevent="submit" style="display: grid; gap: 0.6rem">
          <input v-model="form.username" :placeholder="t('login.usernamePlaceholder')" :aria-label="t('login.usernamePlaceholder')" autocomplete="username" required />
          <input v-model="form.password" type="password" :placeholder="t('login.passwordSetupPlaceholder')" autocomplete="new-password" required minlength="8" />
          <button class="primary" type="submit">{{ t("login.createAdminBtn") }}</button>
        </form>
      </template>

      <template v-else>
        <h2 style="margin-top: 0">{{ t("login.title") }}</h2>
        <form @submit.prevent="submit" style="display: grid; gap: 0.6rem">
          <input v-model="form.username" :placeholder="t('login.usernamePlaceholder')" :aria-label="t('login.usernamePlaceholder')" autocomplete="username" required />
          <input v-model="form.password" type="password" :placeholder="t('login.passwordPlaceholder')" :aria-label="t('login.passwordPlaceholder')" autocomplete="current-password" required />
          <button class="primary" type="submit">{{ t("login.signInBtn") }}</button>
        </form>
      </template>

      <p v-if="error" class="small" style="color: var(--bad)">{{ error }}</p>
    </div>
  </main>
</template>
<style scoped>
.gate { max-width: none; min-height: 100vh; display: grid; place-items: center; padding: 1rem; }
.panel { width: min(25rem, 100%); padding: 2rem; color: var(--text); margin: 0; }
h1 { display: flex; align-items: center; gap: 0.8rem; font-size: 2.4rem; letter-spacing: -0.04em; margin-bottom: 1.2rem; }
</style>
