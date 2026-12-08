<script setup lang="ts">
interface PrintRow { id: number; model_name: string | null; printer_name: string | null; technology: string | null; result: string; cause: string | null; notes: string | null; est_amount: number | null; cost: number | null; created_at: string; material: string | null; color_name: string | null }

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

async function uploadGcode(files: FileList | null) {
  if (!files?.length) return
  uploading.value = true
  uploadMessage.value = ""
  try {
    const fd = new FormData()
    for (const f of files) fd.append("files", f, f.name)
    const res = await $fetch("/api/decoupes/upload", { method: "POST", body: fd })
    const linked = res.saved.filter((s: any) => s.modelId).length
    uploadMessage.value = `${res.saved.length} fichier(s) déposé(s), ${linked} rattaché(s) à un modèle`
  } catch (err: any) {
    uploadMessage.value = `Échec : ${err.statusMessage ?? err.message}`
  } finally {
    uploading.value = false
    if (uploadInput.value) uploadInput.value.value = ""
  }
}
</script>

<template>
  <main>
    <h1>Historique d'impression</h1>

    <div class="panel">
      <strong>Déposer des fichiers découpés</strong>
      <p class="small muted" style="margin: 0.3rem 0 0.6rem">
        G-code, .ctb, .goo… Exportés depuis Atelier (nom portant l'identifiant du modèle), ils sont rattachés automatiquement à la bonne fiche.
      </p>
      <input ref="uploadInput" type="file" multiple accept=".gcode,.bgcode,.gcode.3mf,.ctb,.goo,.pwmx,.3mf" @change="uploadGcode(($event.target as HTMLInputElement).files)" />
      <span v-if="uploading" class="muted small"> Envoi…</span>
      <span v-if="uploadMessage" class="small">{{ uploadMessage }}</span>
    </div>

    <div class="panel">
      <select v-model="resultFilter" style="margin-bottom: 0.8rem">
        <option value="">Tous résultats</option>
        <option value="reussi">réussi</option>
        <option value="rate">raté</option>
        <option value="a_refaire">à refaire</option>
      </select>

      <table v-if="prints.length">
        <thead><tr><th>Date</th><th>Modèle</th><th>Imprimante</th><th>Matière</th><th>Résultat</th><th>Notes</th></tr></thead>
        <tbody>
          <tr v-for="p in prints" :key="p.id">
            <td>{{ p.created_at.slice(0, 16) }}</td>
            <td><NuxtLink v-if="p.model_name" :to="`/models/${p.id}`">{{ p.model_name }}</NuxtLink><span v-else class="muted">—</span></td>
            <td>{{ p.printer_name ?? "—" }}</td>
            <td class="small muted">{{ p.material ?? "" }} {{ p.color_name ?? "" }}</td>
            <td><span class="badge" :class="p.result === 'reussi' ? 'ok' : p.result === 'rate' ? 'bad' : 'warn'">{{ p.result }}</span></td>
            <td class="small muted">{{ [p.cause, p.notes].filter(Boolean).join(" — ") }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">Aucune impression enregistrée.</p>
    </div>
  </main>
</template>