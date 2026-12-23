<script setup lang="ts">
export interface CardModel { id: number; name: string; license?: string | null; creator?: string | null; completeness?: string; manual_status?: string | null; mesh_count?: number; total_size?: number; cover_url?: string | null; render_url?: string | null }
defineProps<{ model: CardModel; subtitle?: string; selecting?: boolean; picked?: boolean; open?: boolean }>()
const emit = defineEmits<{ toggle: []; look: [event: MouseEvent] }>()
const { t, tCompleteness } = useI18n()
const shortlist = useShortlist()

/** Only what needs attention: “unverified” on 5,000 cards says nothing. */
function notice(m: CardModel): { cls: string; label: string } | null {
  if (m.manual_status === "imprime_avec_succes") return { cls: "ok", label: t("status.printedSuccess") }
  if (m.manual_status === "verifie_complet") return { cls: "ok", label: t("status.verifiedComplete") }
  if (/^(probablement )?incomplet|^archive$/.test(m.completeness ?? "")) return { cls: "warn", label: tCompleteness(m.completeness!) }
  if (m.completeness === "vide") return { cls: "bad", label: tCompleteness(m.completeness) }
  return null
}
</script>

<template>
  <article class="card" :class="{ picked, open }">
    <button v-if="selecting" class="face" :aria-pressed="picked" @click="emit('toggle')">
      <ModelPicture :cover="model.cover_url" :drawing="model.render_url" /><strong>{{ model.name }}</strong>
    </button>
    <NuxtLink v-else :to="`/models/${model.id}`" class="face" @click.capture="emit('look', $event)">
      <ModelPicture :cover="model.cover_url" :drawing="model.render_url" /><strong>{{ model.name }}</strong>
    </NuxtLink>
    <span v-if="subtitle" class="small muted">{{ subtitle }}</span>
    <span v-if="notice(model)" class="badge" :class="notice(model)!.cls">{{ notice(model)!.label }}</span>
    <button v-if="!selecting && model.mesh_count" class="keep" :aria-pressed="shortlist.has(model.id)" :aria-label="t('choose.keep', { name: model.name })" :title="t('choose.keepShort')" @click="shortlist.toggle(model.id)"><AppIcon name="heart" :filled="shortlist.has(model.id)" /></button>
  </article>
</template>

<style scoped>
.card { position: relative; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 0.15rem; }
.face { display: block; width: 100%; padding: 0; border: 0; background: none; color: inherit; text-align: left; text-decoration: none; }
.face:hover { text-decoration: none; }
.face:hover strong { color: var(--accent); }
.picture { border-radius: var(--r-m); background: var(--panel); }
.face strong { display: block; margin-top: 0.5rem; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
.card.open .face:focus-visible { outline: none; }
.card.open .picture { outline: 3px solid var(--accent); outline-offset: 2px; }
.card.picked .picture { outline: 3px solid var(--accent); outline-offset: 2px; }
.keep { position: absolute; top: 0.45rem; right: 0.45rem; padding: 0.42rem; border: 0; border-radius: var(--r-m); background: var(--panel); color: var(--muted); opacity: 0; }
.card:hover .keep, .keep:focus-visible, .keep[aria-pressed="true"] { opacity: 1; }
.keep[aria-pressed="true"] { color: var(--accent); }
@media (hover: none) { .keep { opacity: 1; } }
</style>
