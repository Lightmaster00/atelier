<script setup lang="ts">
/** One line weight, one 20-unit grid. */
const PATHS = {
  library: "M3 4h5v12H3zM8 4h4v12H8zM12.6 5.1l3.4-.9 2.6 11-3.4.9z",
  heart: "M10 16.5S3 12.6 3 7.9A3.7 3.7 0 0 1 10 6a3.7 3.7 0 0 1 7 1.9c0 4.7-7 8.6-7 8.6z",
  queue: "M6 5h11M6 10h11M6 15h7M3 5h.01M3 10h.01M3 15h.01",
  history: "M10 5.5V10l3 2M3.2 8.2A7 7 0 1 1 3 11M3 4.5v4h4",
  spool: "M4 3.5h12M4 16.5h12M6 3.5v13M14 3.5v13M6 7.5h8M6 10h8M6 12.500h8",
  printer: "M3 16.500h14M4.500 16.500v-13h11v13M4.500 6.500h11M10 6.500v3M8.600 9.500h2.800l-1.400 2z",
  find: "M8.500 14a5.500 5.500 0 1 0 0-11 5.500 5.500 0 0 0 0 11zM12.600 12.600 17 17",
  tag: "M3 9.500V3.500h6l8 8-6 6zM6.300 6.800h.01",
  broom: "M16.500 3 9.500 10M6 9.500l4.500 4.500-3.500 3H3.500v-3.500z",
  inbox: "M3 11.500 5 4h10l2 7.500v4.500H3zM3 11.500h4l1 2h4l1-2h4",
  settings: "M3 6h8M15 6h2M3 14h2M9 14h8M13 4v4M7 12v4",
  grid: "M3.500 3.500h5.500v5.500H3.500zM11 3.500h5.500v5.500H11zM3.500 11h5.500v5.500H3.500zM11 11h5.500v5.500H11z",
  dense: "M3 3h3.500v3.500H3zM8.300 3h3.500v3.500H8.300zM13.500 3H17v3.500h-3.500zM3 8.300h3.500v3.500H3zM8.300 8.300h3.500v3.500H8.300zM13.500 8.300H17v3.500h-3.500zM3 13.500h3.500V17H3zM8.300 13.500h3.500V17H8.300zM13.500 13.500H17V17h-3.500z",
  rows: "M3 5h14M3 10h14M3 15h14",
  close: "M5 5l10 10M15 5 5 15",
  menu: "M3 5.500h14M3 10h14M3 14.500h14",
  add: "M10 13V3.500M6 7.500l4-4 4 4M3.500 13v3.500h13V13",
  back: "M12 4.500 6.500 10l5.500 5.500",
} as const
defineProps<{ name: keyof typeof PATHS; filled?: boolean; size?: number }>()
</script>

<template>
  <svg :width="size ?? 18" :height="size ?? 18" viewBox="0 0 20 20" :fill="filled ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="PATHS[name]" /></svg>
</template>

<style scoped>svg { display: block; flex: none; }</style>
