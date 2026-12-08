<script setup lang="ts">
// Placeholder V1a — l'interface Bibliothèque arrive ici.
const health = ref<{ ok: boolean; name: string; version: string } | null>(null)

onMounted(async () => {
  try {
    health.value = await $fetch("/api/health")
  } catch {
    health.value = null
  }
})
</script>

<template>
  <main style="font-family: system-ui, sans-serif; max-width: 720px; margin: 3rem auto; padding: 0 1rem">
    <h1>Bibliothèque 3D</h1>
    <p>Squelette du projet — nom de travail <code>library3d</code>.</p>
    <p v-if="health">
      API : <strong>{{ health.name }}</strong> v{{ health.version }} — opérationnelle ✅
    </p>
    <p v-else>API injoignable ❌</p>
  </main>
</template>