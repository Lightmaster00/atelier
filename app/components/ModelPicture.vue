<script setup lang="ts">
/** Photo of the pack, else the picture drawn by the robot, else a neutral mark. */
const props = defineProps<{ cover?: string | null; drawing?: string | null }>()
const failed = ref(0) // a broken photo falls back to the drawing
const sources = computed(() => [props.cover, props.drawing].filter((s): s is string => !!s))
const src = computed(() => sources.value[failed.value])
watch(sources, () => { failed.value = 0 })
</script>

<template>
  <span class="picture" :class="{ drawn: src && src === drawing, none: !src }">
    <img v-if="src" :src="src" alt="" loading="lazy" @error="failed++" />
    <svg v-else viewBox="0 0 48 48" aria-hidden="true"><path d="M24 5 41 14.5v19L24 43 7 33.5v-19zM7 14.5 24 24l17-9.5M24 24v19" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" /></svg>
  </span>
</template>

<style scoped>
.picture { display: flex; align-items: center; justify-content: center; background: var(--panel-2); overflow: hidden; aspect-ratio: 1; width: 100%; }
img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 20%; }
.drawn img { object-fit: contain; padding: 5%; }
svg { width: 26%; color: var(--muted); opacity: 0.45; }
</style>
