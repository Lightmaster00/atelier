<script setup lang="ts">
// Connexion + installation guidée (premier lancement : création du compte admin).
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
  <main style="max-width: 420px; margin: 15vh auto">
    <div class="panel">
      <h1 style="margin-top: 0">Atelier</h1>

      <p v-if="configured === null" class="muted small">{{ t("common.loading") }}</p>

      <template v-else-if="configured === false">
        <h2 style="margin-top: 0">{{ t("login.welcome") }}</h2>
        <p class="small muted">{{ t("login.firstRunHint") }}</p>
        <form @submit.prevent="submit" style="display: grid; gap: 0.6rem">
          <input v-model="form.username" :placeholder="t('login.usernamePlaceholder')" autocomplete="username" required />
          <input v-model="form.password" type="password" :placeholder="t('login.passwordSetupPlaceholder')" autocomplete="new-password" required minlength="8" />
          <button class="primary" type="submit">{{ t("login.createAdminBtn") }}</button>
        </form>
      </template>

      <template v-else>
        <h2 style="margin-top: 0">{{ t("login.title") }}</h2>
        <form @submit.prevent="submit" style="display: grid; gap: 0.6rem">
          <input v-model="form.username" :placeholder="t('login.usernamePlaceholder')" autocomplete="username" required />
          <input v-model="form.password" type="password" :placeholder="t('login.passwordPlaceholder')" autocomplete="current-password" required />
          <button class="primary" type="submit">{{ t("login.signInBtn") }}</button>
        </form>
      </template>

      <p v-if="error" class="small" style="color: var(--bad)">{{ error }}</p>
    </div>
  </main>
</template>