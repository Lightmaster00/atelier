<script setup lang="ts">
/** Build volume drawn to scale: the same millimetre has the same length on every printer. */
const props = defineProps<{ x: number; y: number; z: number; max: number }>()
const box = computed(() => {
  const k = 118 / props.max, w = props.x * k, d = props.y * k, h = props.z * k
  const p = (x: number, y: number, z: number) => [130 + (x - w / 2) * 0.87 - (y - d / 2) * 0.87, 178 + (x - w / 2 + y - d / 2) * 0.42 - z] as const
  const path = (...pts: Array<readonly [number, number]>) => pts.map((q, i) => `${i ? "L" : "M"}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join("") + "Z"
  const grid: string[] = []
  for (let mm = 50; mm < props.x; mm += 50) { const a = p(mm * k, 0, 0), b = p(mm * k, d, 0); grid.push(`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`) }
  for (let mm = 50; mm < props.y; mm += 50) { const a = p(0, mm * k, 0), b = p(w, mm * k, 0); grid.push(`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`) }
  return { bed: path(p(0, 0, 0), p(w, 0, 0), p(w, d, 0), p(0, d, 0)), top: path(p(0, 0, h), p(w, 0, h), p(w, d, h), p(0, d, h)),
    posts: [[0, 0], [w, 0], [w, d], [0, d]].map(([a, b]) => { const s = p(a!, b!, 0), e = p(a!, b!, h); return `M${s[0]} ${s[1]}L${e[0]} ${e[1]}` }).join(""), grid: grid.join("") }
})
</script>

<template>
  <svg viewBox="0 0 260 260" class="scene" aria-hidden="true">
    <path :d="box.bed" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.5" /><path :d="box.grid" stroke="var(--accent)" stroke-width=".7" opacity=".5" fill="none" />
    <path :d="box.posts + box.top" fill="none" stroke="var(--scene-text)" stroke-width="1" opacity=".75" />
  </svg>
</template>

<style scoped>svg { display: block; width: 100%; aspect-ratio: 1; border-radius: var(--r-m); }</style>
