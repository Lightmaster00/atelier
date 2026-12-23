<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router"
defineProps<{ to: RouteLocationRaw; label: string; count: number; cover?: string | null; drawing?: string | null }>()
</script>

<template>
  <NuxtLink :to="to" class="tile">
    <ModelPicture :cover="cover" :drawing="drawing" />
    <span class="caption"><strong>{{ label }}</strong><span class="num">{{ count.toLocaleString() }}</span></span>
  </NuxtLink>
</template>

<style scoped>
.tile { display: block; color: inherit; text-decoration: none; border-radius: var(--r-m); overflow: hidden; background: var(--panel); }
.tile:hover { text-decoration: none; outline: 2px solid var(--accent); }
.tile :deep(.picture) { aspect-ratio: 5 / 4; }
.caption { display: flex; justify-content: space-between; gap: 0.6rem; padding: 0.5rem 0.65rem; align-items: baseline; }
.caption strong { font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
.caption .num { color: var(--muted); font-size: 0.88rem; }
</style>
