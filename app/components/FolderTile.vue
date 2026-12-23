<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router"
defineProps<{ to: RouteLocationRaw; label: string; count: number; cover?: string | null; drawing?: string | null }>()
</script>

<template>
  <NuxtLink :to="to" class="tile">
    <ModelPicture :cover="cover" :drawing="drawing" />
    <span class="caption"><strong>{{ label }}</strong><span class="muted">{{ count.toLocaleString() }}</span></span>
  </NuxtLink>
</template>

<style scoped>
.tile { display: block; color: inherit; text-decoration: none; border-radius: 8px; overflow: hidden; background: var(--panel); border: 1px solid var(--border); }
.tile:hover { border-color: var(--accent); }
.tile :deep(.picture) { aspect-ratio: 4 / 3; }
.tile :deep(img) { object-position: 50% 20%; }
.caption { display: flex; justify-content: space-between; gap: 0.6rem; padding: 0.55rem 0.7rem; align-items: baseline; }
.caption strong { font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
.caption .muted { font-variant-numeric: tabular-nums; font-size: 0.85rem; }
</style>
