<script setup lang="ts">
/** Shown instead of a page that does not exist, or that failed. */
const props = defineProps<{ error: { statusCode?: number; statusMessage?: string; message?: string } }>()
const { t, initLocale } = useI18n()
onMounted(initLocale)
const text = computed(() => (props.error.statusCode === 404 ? t("common.noPage") : t("common.failed", { msg: props.error.statusMessage || props.error.message || "" })))
</script>

<template>
  <main class="lost">
    <AppLogo :size="64" />
    <h1>{{ text }}</h1>
    <button class="primary" @click="clearError({ redirect: '/' })">{{ t("common.home") }}</button>
  </main>
</template>

<style scoped>
.lost { min-height: 100vh; display: grid; place-content: center; justify-items: start; gap: 1.2rem; padding: 2rem; }
h1 { margin: 0; font-size: clamp(2rem, 5vw, 3.6rem); font-weight: 800; letter-spacing: -0.04em; max-width: 16ch; }
</style>
