<script setup lang="ts">
interface PrintRow { id: number; model_id: number | null; model_name: string | null; printer_name: string | null; technology: string | null; result: string; cause: string | null; notes: string | null; est_amount: number | null; cost: number | null; created_at: string; material: string | null; color_name: string | null; photo_path: string | null }

const { t, tResult } = useI18n()

const prints = ref<PrintRow[]>([])
const resultFilter = ref("")
const uploadInput = ref<HTMLInputElement | null>(null)
const uploading = ref(false)
const uploadMessage = ref("")

async function load() {
  const params: Record<string, string> = {}
  if (resultFilter.value) params.result = resultFilter.value
  prints.value = await $fetch("/api/prints", { params })
}
onMounted(load)
watch(resultFilter, load)

// Photo par impression
const photoInput = ref<HTMLInputElement | null>(null)
const photoTarget = ref<number | null>(null)

function pickPhoto(id: number) {
  photoTarget.value = id
  photoInput.value?.click()
}

async function onPhotoChosen(e: Event) {
  const el = e.target as HTMLInputElement
  const f = el.files?.[0]
  if (!f || !photoTarget.value) return
  const fd = new FormData()
  fd.append("photo", f, f.name)
  try {
    await $fetch(`/api/prints/${photoTarget.value}/photo`, { method: "POST", body: fd })
    await load()
  } catch (err: any) {
    uploadMessage.value = `${t("model.photoLabel")} : ${err.statusMessage ?? err.message}`
  } finally {
    el.value = ""
  }
}

async function uploadGcode(files: FileList | null) {
  if (!files?.length) return
  uploading.value = true
  uploadMessage.value = ""
  try {
    const fd = new FormData()
    for (const f of files) fd.append("files", f, f.name)
    const res = await $fetch("/api/decoupes/upload", { method: "POST", body: fd })
    const linked = res.saved.filter((s: any) => s.modelId).length
    uploadMessage.value = t("history.uploaded", { files: res.saved.length, linked })
  } catch (err: any) {
    uploadMessage.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    uploading.value = false
    if (uploadInput.value) uploadInput.value.value = ""
  }
}
const viewing = ref<{ src: string; name: string } | null>(null)
</script>

<template>
  <main>
    <PhotoViewer v-if="viewing" :pictures="[viewing]" :start="0" @close="viewing = null" />
    <h1>{{ t("history.title") }}</h1>

    <div class="panel">
      <strong>{{ t("history.dropTitle") }}</strong>
      <p class="small muted" style="margin: 0.3rem 0 0.6rem">
        {{ t("history.dropHint") }}
      </p>
      <input ref="uploadInput" type="file" multiple accept=".gcode,.bgcode,.gcode.3mf,.ctb,.goo,.pwmx,.3mf" @change="uploadGcode(($event.target as HTMLInputElement).files)" />
      <span v-if="uploading" class="muted small">{{ t("history.sending") }}</span>
      <span v-if="uploadMessage" class="small">{{ uploadMessage }}</span>
    </div>

    <div class="panel">
      <select v-model="resultFilter" style="margin-bottom: 0.8rem">
        <option value="">{{ t("history.allResults") }}</option>
        <option value="reussi">{{ tResult("reussi") }}</option>
        <option value="rate">{{ tResult("rate") }}</option>
        <option value="a_refaire">{{ tResult("a_refaire") }}</option>
      </select>

      <input ref="photoInput" type="file" accept="image/*" style="display: none" @change="onPhotoChosen" />
      <table v-if="prints.length">
        <thead><tr><th>{{ t("history.thPhoto") }}</th><th>{{ t("history.thDate") }}</th><th>{{ t("history.thModel") }}</th><th>{{ t("history.thPrinter") }}</th><th>{{ t("history.thMaterial") }}</th><th>{{ t("history.thResult") }}</th><th>{{ t("history.thNotes") }}</th></tr></thead>
        <tbody>
          <tr v-for="p in prints" :key="p.id">
            <td style="white-space: nowrap">
              <button v-if="p.photo_path" class="proof" :aria-label="t('viewer.open')" @click="viewing = { src: `/api/prints/${p.id}/photo`, name: p.model_name ?? p.created_at.slice(0, 10) }">
                <img :src="`/api/prints/${p.id}/photo`" alt="photo" style="height: 42px; border-radius: var(--r-l)" loading="lazy" />
              </button>
              <button v-else class="small" @click="pickPhoto(p.id)">{{ t("history.thPhoto") }}</button>
            </td>
            <td>{{ p.created_at.slice(0, 16) }}</td>
            <td><NuxtLink v-if="p.model_id && p.model_name" :to="`/models/${p.model_id}`">{{ p.model_name }}</NuxtLink><span v-else class="muted">—</span></td>
            <td>{{ p.printer_name ?? "—" }}</td>
            <td class="small muted">{{ p.material ?? "" }} {{ p.color_name ?? "" }}</td>
            <td><span class="badge" :class="p.result === 'reussi' ? 'ok' : p.result === 'rate' ? 'bad' : 'warn'">{{ tResult(p.result) }}</span></td>
            <td class="small muted">{{ [p.cause, p.notes].filter(Boolean).join(" — ") }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">{{ t("history.empty") }}</p>
    </div>
  </main>
</template>

<style scoped>
.proof { padding: 0; border: 0; background: none; cursor: zoom-in; }
</style>
