<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router"
/** A folder looks like a model, on a stack: one shape for the whole library. */
defineProps<{ to: RouteLocationRaw; label: string; count: number; cover?: string | null; drawing?: string | null }>()
</script>

<template>
  <NuxtLink :to="to" class="tile">
    <span class="pile"><ModelPicture :cover="cover" :drawing="drawing" /></span>
    <span class="caption"><strong>{{ label }}</strong><span class="num">{{ count.toLocaleString() }}</span></span>
  </NuxtLink>
</template>

<style scoped>
.tile { display: block; min-width: 0; color: inherit; }
.tile:hover { text-decoration: none; }
.tile:hover strong { color: var(--accent); }
.pile { display: block; position: relative; padding-top: 10px; }
.pile::before, .pile::after { content: ""; position: absolute; height: 1.5rem; border-radius: var(--r-m) var(--r-m) 0 0; }
.pile::before { inset: 0 9% auto; background: var(--border); }
.pile::after { inset: 5px 4.5% auto; background: var(--panel-2); filter: brightness(0.96); }
.pile .picture { position: relative; z-index: 1; border-radius: var(--r-m); background: var(--panel); }
.caption { display: flex; justify-content: space-between; gap: 0.6rem; margin-top: 0.5rem; align-items: baseline; }
.caption strong { font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
.caption .num { color: var(--muted); font-size: 0.88rem; }
</style>
