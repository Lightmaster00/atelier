<script setup lang="ts">
interface TidyRow { id: number; source_path: string; proposed: Record<string, string>; confidence: string; status: string; note: string | null; created_at: string }

const queue = ref<TidyRow[]>([])
const verifyList = ref<Array<Record<string, any>>>([])
const orphans = ref<Array<{ id: number; path: string; detected_at: string }>>([])
const verifyMessage = ref("")
const busy = ref<number | null>(null)
const message = ref("")

async function load() {
  const all = await $fetch("/api/queue/tidy")
  queue.value = (all as TidyRow[]).filter((r) => r.status === "en_attente")
  verifyList.value = await $fetch("/api/models", { params: { limit: 200 } }).then((rows) => rows.filter((m: any) => m.verify_state === "a_verifier")).catch(() => [])
  orphans.value = await $fetch("/api/queue/orphans").catch(() => [])
}

async function removeOrphan(o: { id: number; path: string }) {
  if (!confirm(`Supprimer ce .meta3d.json orphelin ?\n${o.path}\n(seul le fichier caché de l'appli est supprimé)`)) return
  await $fetch(`/api/queue/orphans/${o.id}`, { method: "DELETE" })
  await load()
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

async function acceptVerify(m: Record<string, any>) {
  const suggestion = (m.verify_suggestion ?? "").replace(/\s*\(\d+\s*%\)$/, "")
  const license = prompt("Licence à verrouiller :", suggestion)
  if (license == null) return
  try {
    await $fetch(`/api/models/${m.id}/verify`, { method: "POST", body: { action: "accept", license } })
    verifyMessage.value = `« ${license} » verrouillée sur ${m.name}`
  } catch (err: any) {
    verifyMessage.value = `Échec : ${err.statusMessage ?? err.message}`
  }
  await load()
}

async function dismissVerify(m: Record<string, any>) {
  await $fetch(`/api/models/${m.id}/verify`, { method: "POST", body: { action: "dismiss" } })
  verifyMessage.value = `Suggestion écartée sur ${m.name}`
  await load()
}
</script>

<template>
  <main>
    <h1>Files du robot</h1>
    <p v-if="message" class="panel small">{{ message }}</p>
    <p v-if="verifyMessage" class="panel small">{{ verifyMessage }}</p>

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
      <p class="small muted">Modèles dont la licence a été suggérée par l'IA (Ollama, optionnel) sous le seuil de confiance. Accepter verrouille la licence ; écarter la laisse vide.</p>
      <div v-for="m in verifyList" :key="m.id" style="border-top: 1px solid var(--border); padding: 0.5rem 0">
        <NuxtLink :to="`/models/${m.id}`">{{ m.name }}</NuxtLink>
        <span v-if="m.verify_suggestion" class="badge warn" style="margin-left: 0.5rem">? {{ m.verify_suggestion }}</span>
        <div style="margin-top: 0.3rem; display: flex; gap: 0.5rem">
          <button class="primary small" @click="acceptVerify(m)">Accepter</button>
          <button class="small" @click="dismissVerify(m)">Écarter</button>
        </div>
      </div>
      <p v-if="!verifyList.length" class="muted small">File vide.</p>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">.meta3d.json orphelins ({{ orphans.length }})</h2>
      <p class="small muted">Dossiers de modèle déplacés ou supprimés à la main : leur fichier caché traîne. Nettoyage sur demande explicite — jamais automatique, et uniquement le fichier de l'appli.</p>
      <div v-for="o in orphans" :key="o.id" style="border-top: 1px solid var(--border); padding: 0.5rem 0">
        <code class="small">{{ o.path }}</code>
        <button class="danger small" style="margin-left: 0.6rem" @click="removeOrphan(o)">Nettoyer</button>
      </div>
      <p v-if="!orphans.length" class="muted small">Aucun orphelin.</p>
    </div>
  </main>
</template>