<script setup lang="ts">
/** Photos over the whole window, without leaving the page. */
const props = defineProps<{ pictures: Array<{ src: string; name: string }>; start: number }>()
const emit = defineEmits<{ close: [index: number] }>()
const { t } = useI18n()
const box = ref<HTMLDialogElement>()
const at = ref(props.start)
const picture = computed(() => props.pictures[at.value]!)
const turn = (by: number) => { at.value = (at.value + by + props.pictures.length) % props.pictures.length }
onMounted(() => { box.value?.showModal(); document.documentElement.style.overflow = "hidden" })
onBeforeUnmount(() => { document.documentElement.style.overflow = "" })
</script>

<template>
  <Teleport to="body">
    <dialog ref="box" class="viewer" :aria-label="picture.name" @close="emit('close', at)" @keydown.left="turn(-1)" @keydown.right="turn(1)">
      <img :key="picture.src" :src="picture.src" :alt="picture.name" @click="box?.close()" />
      <button class="shut" autofocus :aria-label="t('viewer.close')" :title="t('viewer.close')" @click="box?.close()"><AppIcon name="close" :size="24" /></button>
      <template v-if="pictures.length > 1">
        <button class="side" :aria-label="t('viewer.previous')" @click="turn(-1)"><AppIcon name="back" :size="28" /></button>
        <button class="side next" :aria-label="t('viewer.next')" @click="turn(1)"><AppIcon name="back" :size="28" /></button>
        <span class="num">{{ at + 1 }} / {{ pictures.length }}</span>
      </template>
    </dialog>
  </Teleport>
</template>

<style scoped>
.viewer { width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 1.2rem; border: 0; box-sizing: border-box; background: rgb(8 6 10 / 0.97); color: #fff; overflow: hidden; }
.viewer[open] { display: grid; place-items: center; }
.viewer::backdrop { background: none; }
img { max-width: 100%; max-height: calc(100dvh - 2.4rem); object-fit: contain; border-radius: 12px; cursor: zoom-out; }
button { position: absolute; width: 3.2rem; height: 3.2rem; display: grid; place-items: center; padding: 0; border: 0; border-radius: 99px; background: rgb(40 36 46 / 0.9); color: #fff; }
button:hover { background: rgb(75 68 84); }
button:focus-visible { outline-color: #fff; }
.shut { top: 1.2rem; right: 1.2rem; }
.side { left: 1.2rem; top: calc(50% - 1.6rem); }
.side.next { left: auto; right: 1.2rem; } .side.next svg { transform: scaleX(-1); }
.num { position: absolute; bottom: 1.2rem; left: 50%; translate: -50% 0; padding: 0.3rem 0.9rem; border-radius: 99px; background: rgb(40 36 46 / 0.9); font-weight: 600; }
</style>
