<script setup lang="ts">
/** Photo of the pack, else the picture drawn by the robot in the colour of the model, else a neutral mark. */
const props = defineProps<{ cover?: string | null; drawing?: string | null; seed?: number | string }>()
const failed = ref(0) // a broken photo falls back to the drawing
const sources = computed(() => [props.cover, props.drawing].filter((s): s is string => !!s))
const src = computed(() => sources.value[failed.value])
watch(sources, () => { failed.value = 0 })
const style = computed(() => (props.seed === undefined ? undefined : paintStyle(paintOf(props.seed))))
// The drawing is grey on nothing: its own shape cuts the colour laid over it.
const mask = computed(() => (src.value && src.value === props.drawing ? { maskImage: `url("${src.value}")` } : undefined))
</script>

<template>
  <span class="picture" :class="{ drawn: mask, none: !src }" :style="style">
    <img v-if="src" :src="src" alt="" loading="lazy" @error="failed++" />
    <svg v-else viewBox="0 0 48 48" aria-hidden="true"><path d="M24 5 41 14.5v19L24 43 7 33.5v-19zM7 14.5 24 24l17-9.5M24 24v19" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" /></svg>
    <span v-if="mask" class="resin" :style="mask" />
  </span>
</template>

<style scoped>
.picture { position: relative; isolation: isolate; display: flex; align-items: center; justify-content: center; background: var(--ground, var(--panel-2)); overflow: hidden; aspect-ratio: 1; width: 100%; }
img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 20%; }
.drawn img { position: absolute; inset: 6%; width: 88%; height: 88%; object-fit: contain; object-position: center; filter: brightness(1.28) contrast(1.12); }
.resin { position: absolute; inset: 6%; background: var(--resin, #d5d8df); mix-blend-mode: multiply; mask-size: contain; mask-position: center; mask-repeat: no-repeat; }
svg { width: 26%; color: #fff; opacity: 0.35; }
</style>
