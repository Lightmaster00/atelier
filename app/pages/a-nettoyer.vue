<script setup lang="ts">
interface Row { id: number; name: string; license: string | null; creator: string | null; collection: string | null; path: string; total_size: number }
interface Cleanup {
  duplicates: Array<{ key: string; size: number; models: Row[] }>
  creators: Array<{ value: string; models: Row[] }>
  unknown_creators: number
  licenses: Array<{ license: string; suggestion: string | null; reason: "alias" | "close" | "counter"; models: Row[] }>
  without_license: number
}
const SHOWN = 30
const { t } = useI18n()
const data = ref<Cleanup | null>(null)
const error = ref("")
const message = ref("")
const busy = ref("")
const tab = ref<"creators" | "licenses" | "duplicates">("creators")
const limit = ref(SHOWN)
const excluded = ref<Set<number>>(new Set()) // unticked creator suggestions
const targets = reactive<Record<string, string>>({}) // license → replacement typed by the user
watch(tab, () => { limit.value = SHOWN })

async function load() {
  try {
    const fresh = await $fetch<Cleanup>("/api/cleanup")
    for (const l of fresh.licenses) targets[l.license] ??= l.suggestion ?? ""
    data.value = fresh
  } catch (err: any) {
    error.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  }
}
onMounted(load)

const gb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`)
const kept = (models: Row[]) => models.filter((m) => !excluded.value.has(m.id))
function exclude(id: number) {
  const s = new Set(excluded.value)
  if (!s.delete(id)) s.add(id)
  excluded.value = s
}

async function fix(key: string, models: Row[], patch: Record<string, string>) {
  const value = Object.values(patch)[0]!
  if (!models.length || !value.trim() || !confirm(t("cleanup.confirm", { value, n: models.length }))) return
  busy.value = key
  message.value = ""
  try {
    const res = await $fetch<{ updated: number; failed: unknown[] }>("/api/models/bulk", { method: "POST", body: { ids: models.map((m) => m.id), patch } })
    message.value = t(res.failed.length ? "bulk.partial" : "bulk.done", { n: res.updated, failed: res.failed.length })
    await load()
  } catch (err: any) {
    message.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    busy.value = ""
  }
}
async function ignore(kind: "duplicate" | "license", key: string) {
  busy.value = key
  try {
    await $fetch("/api/cleanup/ignore", { method: "POST", body: { kind, key } })
    await load()
  } catch (err: any) {
    message.value = t("common.failed", { msg: err.statusMessage ?? err.message })
  } finally {
    busy.value = ""
  }
}
const suggested = computed(() => data.value?.creators.reduce((n, c) => n + c.models.length, 0) ?? 0)
const freed = computed(() => gb(data.value?.duplicates.reduce((n, d) => n + d.size, 0) ?? 0))
</script>

<template>
  <main>
    <h1>{{ t("nav.cleanup") }}</h1>
    <p class="small muted">{{ t("cleanup.hint") }}</p>
    <p v-if="error" class="badge bad">{{ error }}</p>
    <p v-else-if="!data">{{ t("common.loading") }}</p>
    <template v-else>
      <div class="tabs" role="group" :aria-label="t('nav.cleanup')">
        <button :class="{ primary: tab === 'creators' }" :aria-pressed="tab === 'creators'" @click="tab = 'creators'">{{ t("cleanup.creators", { n: suggested }) }}</button>
        <button :class="{ primary: tab === 'licenses' }" :aria-pressed="tab === 'licenses'" @click="tab = 'licenses'">{{ t("cleanup.licenses", { n: data.licenses.length }) }}</button>
        <button :class="{ primary: tab === 'duplicates' }" :aria-pressed="tab === 'duplicates'" @click="tab = 'duplicates'">{{ t("cleanup.duplicates", { n: data.duplicates.length }) }}</button>
      </div>
      <p v-if="message" class="panel small" role="status">{{ message }}</p>

      <section v-if="tab === 'creators'">
        <p class="small muted">
          {{ t("cleanup.creatorsHint") }}
          <NuxtLink :to="{ path: '/', query: { creator: 'Inconnu', nsfw: 'show' } }">{{ t("cleanup.unknownCreators", { n: data.unknown_creators }) }}</NuxtLink>
        </p>
        <div v-for="c in data.creators.slice(0, limit)" :key="c.value" class="panel">
          <div class="line">
            <strong>{{ c.value }}</strong>
            <button class="primary small" :disabled="!!busy || !kept(c.models).length" @click="fix(c.value, kept(c.models), { creator: c.value })">
              {{ busy === c.value ? "…" : t("cleanup.applyTo", { n: kept(c.models).length }) }}
            </button>
          </div>
          <details>
            <summary class="small muted">{{ t("common.models", { n: c.models.length }) }}</summary>
            <label v-for="m in c.models" :key="m.id" class="pick small">
              <input type="checkbox" :checked="!excluded.has(m.id)" @change="exclude(m.id)" />
              <span>{{ m.name }} <span class="muted">— {{ m.collection }}</span></span>
            </label>
          </details>
        </div>
        <p v-if="!data.creators.length" class="panel muted">{{ t("cleanup.nothing") }}</p>
      </section>

      <section v-else-if="tab === 'licenses'">
        <p class="small muted">
          {{ t("cleanup.licensesHint") }}
          <NuxtLink :to="{ path: '/', query: { license: '__none__', nsfw: 'show' } }">{{ t("cleanup.withoutLicense", { n: data.without_license }) }}</NuxtLink>
        </p>
        <form v-for="l in data.licenses.slice(0, limit)" :key="l.license" class="panel" @submit.prevent="fix(l.license, l.models, { license: targets[l.license] ?? '' })">
          <div class="line">
            <span><strong>{{ l.license }}</strong> <span class="badge warn">{{ t(`cleanup.reason.${l.reason}`) }}</span></span>
            <span class="line">
              → <input v-model="targets[l.license]" :aria-label="t('model.placeholderLicense')" :placeholder="t('model.placeholderLicense')" />
              <button class="primary small" :disabled="!!busy || !targets[l.license]?.trim()">{{ busy === l.license ? "…" : t("cleanup.applyTo", { n: l.models.length }) }}</button>
              <button type="button" class="small" :disabled="!!busy" @click="ignore('license', l.license)">{{ t("cleanup.fine") }}</button>
            </span>
          </div>
          <p class="small muted" style="margin: 0.5rem 0 0">{{ l.models.slice(0, 5).map((m) => m.name).join(" · ") }}<template v-if="l.models.length > 5"> …</template></p>
        </form>
        <p v-if="!data.licenses.length" class="panel muted">{{ t("cleanup.nothing") }}</p>
      </section>

      <section v-else>
        <p class="small muted">{{ t("cleanup.duplicatesHint", { size: freed }) }}</p>
        <div v-for="d in data.duplicates.slice(0, limit)" :key="d.key" class="panel">
          <div class="line">
            <strong>{{ t("cleanup.copies", { n: d.models.length, size: gb(d.size) }) }}</strong>
            <button class="small" :disabled="!!busy" @click="ignore('duplicate', d.key)">{{ t("cleanup.notDuplicate") }}</button>
          </div>
          <p v-for="m in d.models" :key="m.id" class="small" style="margin: 0.4rem 0 0; overflow-wrap: anywhere">
            <NuxtLink :to="`/models/${m.id}`">{{ m.name }}</NuxtLink><br /><span class="muted">{{ m.path }}</span>
          </p>
        </div>
        <p v-if="!data.duplicates.length" class="panel muted">{{ t("cleanup.nothing") }}</p>
      </section>
      <p v-if="data[tab].length > limit" style="text-align: center">
        <button @click="limit += SHOWN">{{ t("index.more", { shown: limit, total: data[tab].length }) }}</button>
      </p>
    </template>
  </main>
</template>

<style scoped>
.tabs { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.8rem; }
.line { display: flex; gap: 0.6rem; align-items: center; justify-content: space-between; flex-wrap: wrap; }
.pick { display: flex; gap: 0.5rem; padding: 0.25rem 0; }
summary { cursor: pointer; margin-top: 0.4rem; }
</style>
