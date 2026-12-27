<script setup lang="ts">
const { t } = useI18n()

const settings = ref<Record<string, string>>({})
const scanning = ref(false)
const scanMessage = ref("")
const spoolmanUrl = ref("")
const spoolmanMessage = ref("")

// Per-device access tokens (admin)
const me = ref<{ username: string; role: string } | null>(null)
const tokenName = ref("")
const newToken = ref("")
const tokenMessage = ref("")

// Comptes : administrateur et membres
const users = ref<Array<{ id: number; username: string; role: string; created_at: string }>>([])
const userForm = reactive({ username: "", password: "", role: "member" })
const userMessage = ref("")

async function load() {
  settings.value = await $fetch("/api/settings")
  me.value = await $fetch("/api/auth/me").catch(() => null)
  if (me.value?.role === "admin") users.value = await $fetch("/api/auth/users").catch(() => [])
}

async function addUser() {
  userMessage.value = ""
  try {
    await $fetch("/api/auth/users", { method: "POST", body: { ...userForm } })
    userForm.username = ""; userForm.password = ""
    await load()
  } catch (err: any) {
    userMessage.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  }
}

async function removeUser(id: number) {
  if (!confirm(t("settings.deleteUserConfirm"))) return
  try {
    await $fetch(`/api/auth/users/${id}`, { method: "DELETE" })
    await load()
  } catch (err: any) {
    userMessage.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  }
}

async function createToken() {
  if (!tokenName.value.trim()) return
  tokenMessage.value = ""
  try {
    const res = await $fetch<{ ok: boolean; token: string }>("/api/auth/token", {
      method: "POST",
      body: { name: tokenName.value.trim() },
    })
    newToken.value = res.token
    tokenName.value = ""
  } catch (err: any) {
    tokenMessage.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  }
}
onMounted(load)

async function saveSettings() {
  await $fetch("/api/settings", { method: "PUT", body: { ...settings.value } })
  scanMessage.value = ""
  alert(t("settings.savedAlert"))
}

async function runScan() {
  scanning.value = true
  scanMessage.value = ""
  try {
    const res = await $fetch("/api/scan", { method: "POST" })
    scanMessage.value = t("common.scanDone", { models: res.models, files: res.files, seconds: (res.durationMs / 1000).toFixed(1) })
  } catch (err: any) {
    scanMessage.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    scanning.value = false
  }
}

async function importSpoolmanFile(e: Event) {
  const el = e.target as HTMLInputElement
  const f = el.files?.[0]
  if (!f) return
  spoolmanMessage.value = t("settings.importing")
  try {
    const fd = new FormData()
    fd.append("file", f, f.name)
    const res = await $fetch<{ imported: number; updated: number; productsCreated: number }>("/api/spoolman/import-file", { method: "POST", body: fd })
    spoolmanMessage.value = t("settings.fileImportDone", { imported: res.imported, updated: res.updated, created: res.productsCreated })
  } catch (err: any) {
    spoolmanMessage.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    el.value = ""
  }
}

async function importSpoolman() {
  if (!spoolmanUrl.value) return
  spoolmanMessage.value = t("settings.importing")
  try {
    const res = await $fetch("/api/spoolman/import", { method: "POST", body: { url: spoolmanUrl.value } })
    spoolmanMessage.value = t("settings.apiImportDone", { filaments: res.filaments, created: res.productsCreated, imported: res.spoolsImported, updated: res.spoolsUpdated })
  } catch (err: any) {
    spoolmanMessage.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  }
}
</script>

<template>
  <main v-if="settings">
    <header class="pagehead"><h1>{{ t("settings.title") }}</h1></header>

    <section class="part">
      <h2>{{ t("settings.generalTitle") }}</h2>
      <div class="panel">
      <div style="display: flex; gap: 1rem; flex-wrap: wrap">
        <label>{{ t("settings.kwhPrice") }}<br /><input v-model="settings.kwh_price" type="number" step="0.01" style="width: 120px" /></label>
        <label>{{ t("settings.resinMargin") }}<br /><input v-model="settings.resin_margin" type="number" step="0.05" style="width: 120px" /></label>
        <label>{{ t("settings.dryDays") }}<br /><input v-model="settings.dry_days" type="number" style="width: 120px" /></label>
      </div>
      <button class="primary" style="margin-top: 0.8rem" @click="saveSettings">{{ t("common.save") }}</button>
      </div>
    </section>

    <section class="part">
      <h2>{{ t("settings.libraryTitle") }}</h2>
      <div class="panel">
      <p class="small muted">{{ t("settings.libraryHint") }}</p>
      <button :disabled="scanning" @click="runScan">{{ scanning ? t("settings.scanning") : t("settings.scanBtn") }}</button>
      <span v-if="scanMessage" class="small" style="margin-left: 0.8rem">{{ scanMessage }}</span>
      </div>
    </section>

    <section id="robot" class="part">
      <h2>{{ t("identify.settingsTitle") }}</h2>
      <div class="panel"><RobotSettings /></div>
    </section>

    <section class="part">
      <h2>{{ t("settings.spoolmanTitle") }}</h2>
      <div class="panel">
      <p class="small muted">{{ t("settings.spoolmanHint") }}</p>
      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap">
        <input v-model="spoolmanUrl" placeholder="http://nas:8000" style="flex: 1; min-width: 220px" />
        <button @click="importSpoolman">{{ t("settings.importBtn") }}</button>
      </div>
      <div style="margin-top: 0.6rem; display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap">
        <span class="small muted">{{ t("settings.orFile") }}</span>
        <input type="file" accept=".csv,.json,text/csv,application/json" @change="importSpoolmanFile($event)" />
      </div>
      <span v-if="spoolmanMessage" class="small">{{ spoolmanMessage }}</span>
      </div>
    </section>

    <section v-if="me?.role === 'admin'" class="part">
      <h2>{{ t("settings.tokensTitle") }}</h2>
      <div class="panel">
      <p class="small muted">{{ t("settings.tokensHint") }}</p>
      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap">
        <input v-model="tokenName" :placeholder="t('settings.deviceNamePlaceholder')" />
        <button @click="createToken">{{ t("settings.createTokenBtn") }}</button>
      </div>
      <p v-if="newToken" class="small" style="margin-top: 0.6rem; word-break: break-all">
        {{ t("settings.tokenCopy") }} <code>{{ newToken }}</code>
      </p>
      <p v-if="tokenMessage" class="small">{{ tokenMessage }}</p>
      </div>
    </section>

    <section v-if="me?.role === 'admin'" class="part">
      <h2>{{ t("settings.accountsTitle") }}</h2>
      <div class="panel">
      <table v-if="users.length">
        <thead><tr><th>{{ t("settings.thUsername") }}</th><th>{{ t("settings.thRole") }}</th><th>{{ t("settings.thCreatedAt") }}</th><th></th></tr></thead>
        <tbody>
          <tr v-for="u in users" :key="u.id">
            <td>{{ u.username }}</td>
            <td><span class="badge" :class="u.role === 'admin' ? 'ok' : ''">{{ u.role }}</span></td>
            <td class="muted small">{{ u.created_at.slice(0, 10) }}</td>
            <td><button v-if="u.id !== me?.id" class="danger small" @click="removeUser(u.id)">{{ t("common.delete") }}</button></td>
          </tr>
        </tbody>
      </table>
      <div style="display: flex; gap: 0.5rem; margin-top: 0.6rem; flex-wrap: wrap">
        <input v-model="userForm.username" :placeholder="t('settings.newUserPlaceholder')" />
        <input v-model="userForm.password" type="password" :placeholder="t('settings.passwordPlaceholder')" autocomplete="new-password" />
        <select v-model="userForm.role">
          <option value="member">{{ t("settings.roleMember") }}</option>
          <option value="admin">{{ t("settings.roleAdmin") }}</option>
        </select>
        <button @click="addUser">{{ t("settings.createBtn") }}</button>
      </div>
      <p v-if="userMessage" class="small">{{ userMessage }}</p>
      </div>
    </section>

    <div class="muted small">
      {{ t("settings.envNoteBefore") }}
      (<code>ATELIER_LIBRARY_PATH</code>, <code>ATELIER_ARRIVEE_PATH</code>, <code>ATELIER_APPDATA</code>) {{ t("settings.envNoteAfter") }}
    </div>
  </main>
  <main v-else><p style="padding: 2rem">{{ t("common.loading") }}</p></main>
</template>

<style scoped>
main { max-width: 68rem; }
.part { display: grid; grid-template-columns: 13rem minmax(0, 1fr); gap: 0.5rem 2rem; margin-bottom: 1.2rem; scroll-margin-top: 1rem; }
.part h2 { margin: 1.1rem 0 0; font-size: 1.05rem; }
.part .panel { margin: 0; }
.panel > p:first-child { margin-top: 0; }
@media (max-width: 900px) { .part { grid-template-columns: minmax(0, 1fr); } .part h2 { margin-top: 0.4rem; } }
</style>
