<script setup lang="ts">
interface TidyRow { id: number; source_path: string; proposed: Record<string, string>; confidence: string; status: string; note: string | null; created_at: string }

const queue = ref<TidyRow[]>([])
const verifyList = ref<Array<Record<string, any>>>([])
const busy = ref<number | null>(null)
const message = ref("")

async function load() {
  const all = await $fetch("/api/queue/tidy")
  queue.value = (all as TidyRow[]).filter((r) => r.status === "en_attente")
  verifyList.value = await $fetch("/api/models", { params: { limit: 200 } }).then((rows) => rows.filter((m: any) => m.verify_state === "a_verifier")).catch(() => [])
}
onMounted(load)

async function validate(row: TidyRow) {
  busy.value = row.id
  try {
    const res = await $fetch(`/api/queue/tidy/${row.id}/validate`, { method: "POST", body: {} })
    message.value = res.duplicate ? `Rangé avec suffixe (doublon possible) : ${res.target}` : `Rangé dans : ${res.target}`
  } catch (err: any) {
    message.value = `Échec : ${err.statusMessage ?? err.message}`
  } finally {
    busy.value = null
    await load()
  }
}

async function dismiss(row: TidyRow) {
  await $fetch(`/api/queue/tidy/${row.id}/dismiss`, { method: "POST" })
  await load()
}
</script>

<template>
  <main>
    <h1>Files du robot</h1>
    <p v-if="message" class="panel small">{{ message }}</p>

    <div class="panel">
      <h2 style="margin-top: 0">À ranger ({{ queue.length }})</h2>
      <p class="small muted">Déposés dans le dossier d'arrivée. La proposition est préremplie ; un clic pour valider. Jamais d'écrasement : suffixe + signalement si doublon possible.</p>
      <div v-for="row in queue" :key="row.id" style="border-top: 1px solid var(--border); padding: 0.7rem 0">
        <strong>{{ row.proposed.name ?? row.source_path }}</strong>
        <span class="badge" :class="row.confidence === 'haute' ? 'ok' : 'warn'" style="margin-left: 0.5rem">confiance {{ row.confidence }}</span>
        <div class="small muted">
          Destination proposée : {{ row.proposed.category }} / {{ row.proposed.creator }} / {{ row.proposed.collection }} / {{ row.proposed.name }}
          <span v-if="row.note"> · {{ row.note }}</span>
        </div>
        <div style="margin-top: 0.4rem; display: flex; gap: 0.5rem">
          <button class="primary small" :disabled="busy === row.id" @click="validate(row)">{{ busy === row.id ? "…" : "Valider le rangement" }}</button>
          <button class="small" @click="dismiss(row)">Ignorer</button>
        </div>
      </div>
      <p v-if="!queue.length" class="muted small">File vide.</p>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">À vérifier ({{ verifyList.length }})</h2>
      <p class="small muted">Modèles dont la licence a été suggérée par l'IA sous le seuil de confiance. La détection IA (Ollama) est optionnelle et vient après le dictionnaire auto-construit.</p>
      <div v-for="m in verifyList" :key="m.id" style="border-top: 1px solid var(--border); padding: 0.5rem 0">
        <NuxtLink :to="`/models/${m.id}`">{{ m.name }}</NuxtLink>
        <span v-if="m.license" class="badge" style="margin-left: 0.5rem">? {{ m.license }}</span>
      </div>
      <p v-if="!verifyList.length" class="muted small">File vide.</p>
    </div>
  </main>
</template>