<script setup lang="ts">
/** An A printed layer by layer; the last one is still hot. Its colours follow the page. */
defineProps<{ size?: number }>()
</script>

<template>
  <svg class="logo" :width="size ?? 30" :height="size ?? 30" viewBox="0 0 100 100" aria-hidden="true">
    <rect class="hot" x="34" y="7" width="32" height="18" rx="9" />
    <rect x="23" y="29.5" width="23" height="18" rx="9" /><rect x="54" y="29.5" width="23" height="18" rx="9" />
    <rect x="12" y="52" width="76" height="18" rx="9" />
    <rect x="2" y="74.5" width="28" height="18" rx="9" /><rect x="70" y="74.5" width="28" height="18" rx="9" />
  </svg>
</template>

<style scoped>
.logo { flex: none; fill: var(--logo); }
.hot { fill: var(--logo-hot); }
</style>
