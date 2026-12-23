<script setup lang="ts">
/** What is going on right now: the queue, the models kept aside, what just arrived. */
interface Thing { id: number; model_id?: number; name: string; license?: string | null; status?: string; cover: string | null; drawing: string | null }
interface Overview { counts: { queue: number; shortlist: number; waiting: number }; recent: Thing[]; queue: Thing[]; shortlist: Thing[]; low_stock: Array<{ id: number; remaining: number; technology: string; material: string; color_name: string | null; color_hex: string | null }>; drawing_left: number }
const props = defineProps<{ nsfw: boolean }>()
const { t } = useI18n()
const data = ref<Overview | null>(null)
watch(() => props.nsfw, async () => { data.value = await $fetch<Overview>("/api/overview", { query: props.nsfw ? { nsfw: "show" } : {} }).catch(() => null) }, { immediate: true })
const busy = computed(() => data.value && (data.value.queue.length || data.value.shortlist.length || data.value.low_stock.length || data.value.counts.waiting || data.value.drawing_left))
</script>

<template>
  <div v-if="data">
    <div v-if="busy" class="bench">
      <section v-if="data.queue.length">
        <h2><NuxtLink to="/a-imprimer">{{ t("nav.printQueue") }}</NuxtLink> <span class="num">{{ data.counts.queue }}</span></h2>
        <ul><li v-for="q in data.queue" :key="q.id"><NuxtLink :to="`/models/${q.model_id}`"><ModelPicture :cover="q.cover" :drawing="q.drawing" /><span>{{ q.name }}<small v-if="q.status === 'en_cours'">{{ t("queue.status.en_cours") }}</small></span></NuxtLink></li></ul>
      </section>
      <section v-if="data.shortlist.length">
        <h2><NuxtLink to="/choisir">{{ t("bench.kept") }}</NuxtLink> <span class="num">{{ data.counts.shortlist }}</span></h2>
        <div class="faces"><NuxtLink v-for="m in data.shortlist" :key="m.id" :to="`/models/${m.id}`" :title="m.name" :aria-label="m.name"><ModelPicture :cover="m.cover" :drawing="m.drawing" /></NuxtLink></div>
      </section>
      <section v-if="data.low_stock.length || data.counts.waiting || data.drawing_left">
        <h2>{{ t("bench.watch") }}</h2>
        <ul class="notes">
          <li v-if="data.counts.waiting"><NuxtLink to="/identifier">{{ t("browse.waiting", { n: data.counts.waiting.toLocaleString() }) }}</NuxtLink></li>
          <li v-for="s in data.low_stock" :key="s.id"><NuxtLink to="/materiaux"><i :style="{ background: s.color_hex ? `#${s.color_hex.replace('#', '')}` : 'var(--muted)' }" />{{ t("bench.low", { what: [s.material, s.color_name].filter(Boolean).join(" "), n: Math.round(s.remaining), unit: s.technology === "filament" ? "g" : "ml" }) }}</NuxtLink></li>
          <li v-if="data.drawing_left">{{ t("bench.drawing", { n: data.drawing_left.toLocaleString() }) }}</li>
        </ul>
      </section>
    </div>
    <section v-if="data.recent.length" class="recent">
      <h2>{{ t("bench.recent") }}</h2>
      <div class="rail" tabindex="0" :aria-label="t('bench.recent')"><NuxtLink v-for="m in data.recent" :key="m.id" :to="`/models/${m.id}`"><ModelPicture :cover="m.cover" :drawing="m.drawing" /><strong>{{ m.name }}</strong></NuxtLink></div>
    </section>
  </div>
</template>

<style scoped>
.bench > section { background: var(--panel); border-radius: var(--r-l); padding: 1.1rem 1.2rem 1.2rem; }
.bench { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 0.9rem; border-radius: var(--r-l); margin-bottom: 1.6rem; }
.bench h2 { margin: 0 0 0.7rem; font-size: 1rem; }
.bench h2 .num { color: var(--muted); font-weight: 400; margin-left: 0.3rem; }
.bench a { color: var(--text); }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.45rem; }
li a { display: flex; gap: 0.7rem; align-items: center; line-height: 1.25; }
li small { display: block; color: var(--accent); }
li .picture { width: 2.4rem; border-radius: var(--r-s); flex: none; }
.faces { display: grid; grid-template-columns: repeat(5, minmax(0, 5rem)); gap: 0.45rem; }
.faces .picture { border-radius: var(--r-s); }
.notes { color: var(--muted); }
.notes i { width: 0.8rem; height: 0.8rem; border-radius: 50%; border: 1px solid var(--border); flex: none; }
.recent h2 { margin-top: 0; }
.rail { display: grid; grid-auto-flow: column; grid-auto-columns: 8.4rem; gap: 0.8rem; overflow-x: auto; padding-bottom: 0.6rem; scrollbar-width: thin; }
.rail a { color: var(--text); font-size: 0.9rem; line-height: 1.25; overflow-wrap: anywhere; }
.rail .picture { border-radius: var(--r-m); background: var(--panel); margin-bottom: 0.4rem; }
.rail strong { font-weight: 560; }
</style>
