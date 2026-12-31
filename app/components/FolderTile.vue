<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router"
/** A universe or a creator: its name first, one of its models beside it. */
const props = defineProps<{ to: RouteLocationRaw; label: string; count: number; cover?: string | null; drawing?: string | null }>()
const { t } = useI18n()
const paint = computed(() => paintStyle(paintOf(props.label)))
</script>

<template>
  <NuxtLink :to="to" class="tile" :style="paint">
    <span class="words"><strong>{{ label }}</strong><span class="num">{{ t("common.models", { n: count.toLocaleString() }) }}</span></span>
    <ModelPicture :cover="cover" :drawing="drawing" />
  </NuxtLink>
</template>

<style scoped>
.tile { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); min-width: 0; height: 11rem; border-radius: var(--r-p); overflow: hidden; background: var(--ground); color: #fff; }
.tile:hover { text-decoration: none; }
.words { display: flex; flex-direction: column; justify-content: space-between; gap: 0.5rem; padding: 1.1rem 0.4rem 1.1rem 1.2rem; }
strong { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; font-size: 1.45rem; line-height: 1.02; font-weight: 700; letter-spacing: -0.03em; overflow-wrap: break-word; hyphens: auto; }
.num { font-size: 0.9rem; opacity: 0.85; }
.picture { height: 100%; aspect-ratio: auto; }
</style>
