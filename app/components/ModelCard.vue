<script setup lang="ts">
export interface CardModel { id: number; name: string; license?: string | null; creator?: string | null; completeness?: string; manual_status?: string | null; mesh_count?: number; total_size?: number; cover_url?: string | null; render_url?: string | null }
const props = defineProps<{ model: CardModel; subtitle?: string; selecting?: boolean; picked?: boolean; open?: boolean }>()
const emit = defineEmits<{ toggle: []; look: [event: MouseEvent] }>()
const { t, tCompleteness } = useI18n()
const shortlist = useShortlist()
const paint = computed(() => paintStyle(paintOf(props.model.id)))
const NuxtLink = resolveComponent("NuxtLink")

/** Only what needs attention: “unverified” on 5,000 cards says nothing. */
const notice = computed(() => {
  const m = props.model
  if (m.manual_status === "imprime_avec_succes") return { cls: "ok", label: t("status.printedSuccess") }
  if (m.manual_status === "verifie_complet") return { cls: "ok", label: t("status.verifiedComplete") }
  if (/^(probablement )?incomplet|^archive$/.test(m.completeness ?? "")) return { cls: "warn", label: tCompleteness(m.completeness!) }
  if (m.completeness === "vide") return { cls: "bad", label: tCompleteness(m.completeness) }
  return null
})
</script>

<template>
  <article class="card" :class="{ picked, open }" :style="paint">
    <component
      :is="selecting ? 'button' : NuxtLink" class="face" v-bind="selecting ? { type: 'button', 'aria-pressed': picked } : { to: `/models/${model.id}` }"
      @click.capture="selecting ? emit('toggle') : emit('look', $event)"
    >
      <ModelPicture :cover="model.cover_url" :drawing="model.render_url" />
      <span class="words"><strong>{{ model.name }}</strong><span v-if="subtitle" class="sub">{{ subtitle }}</span></span>
    </component>
    <span v-if="notice" class="flag" :class="notice.cls">{{ notice.label }}</span>
    <button v-if="!selecting && model.mesh_count !== 0" class="keep" :aria-pressed="shortlist.has(model.id)" :aria-label="t('choose.keep', { name: model.name })" :title="t('choose.keepShort')" @click="shortlist.toggle(model.id)"><AppIcon name="heart" :filled="shortlist.has(model.id)" /></button>
  </article>
</template>

<style scoped>
.card { position: relative; min-width: 0; aspect-ratio: 2 / 3; border-radius: var(--r-p); overflow: hidden; background: var(--ground); color: #fff; }
.face { display: flex; flex-direction: column; width: 100%; height: 100%; padding: 0; border: 0; border-radius: inherit; background: none; color: inherit; text-align: left; }
.face:hover { text-decoration: none; }
.face:focus-visible { outline: 3px solid var(--text); outline-offset: -5px; }
.picture { flex: 1; min-height: 0; aspect-ratio: auto; }
.words { display: block; padding: 0.7rem 1rem 0.95rem; }
strong { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 1.08rem; font-weight: 600; line-height: 1.18; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.sub { display: block; margin-top: 0.15rem; font-size: 0.86rem; opacity: 0.8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.card.open, .card.picked { outline: 4px solid var(--text); outline-offset: 3px; }
.flag { position: absolute; top: 0.7rem; left: 0.7rem; max-width: calc(100% - 4.2rem); padding: 0.16rem 0.65rem; border-radius: 99px; background: #0e0c10; font-size: 0.8rem; font-weight: 600; pointer-events: none; }
.flag.ok { color: #8fe0a2; } .flag.warn { color: #ffd24a; } .flag.bad { color: #ff9a8c; }
.keep { position: absolute; top: 0.5rem; right: 0.5rem; width: 2.75rem; height: 2.75rem; display: grid; place-items: center; padding: 0; border: 0; border-radius: 99px; background: #0e0c10; color: #fff; opacity: 0; }
.card:hover .keep, .keep:focus-visible, .keep[aria-pressed="true"] { opacity: 1; }
@media (hover: none) { .keep { opacity: 1; } }
@media (prefers-reduced-motion: no-preference) {
  .picture :deep(img), .picture :deep(.resin) { transition: scale 0.35s cubic-bezier(0.2, 0.8, 0.2, 1); }
  .face:hover .picture :deep(img), .face:hover .picture :deep(.resin) { scale: 1.05; }
}
</style>
