<script setup lang="ts">
interface StockRow { id: number; remaining: number; product_id: number; technology: string; material: string; color_name: string | null; manufacturer_name: string | null; opened_at: string | null; location: string | null; archived: number; price_paid: number | null; color_hex: string | null; net_weight_g: number | null; net_volume_ml: number | null }
interface ProductRow { id: number; technology: string; material: string; color_name: string | null; color_hex: string | null; manufacturer_name: string | null; total_remaining: number }

const { t } = useI18n()

const route = useRoute()
const highlightedStock = ref<number | null>(route.query.stock ? Number(route.query.stock) : null)

const tab = ref<"filament" | "resine">("filament")
const mats = ref<{ manufacturers: any[]; products: ProductRow[]; stock: StockRow[] } | null>(null)
const settings = ref<Record<string, string>>({})
const showAddProduct = ref(false)
const productForm = reactive({ manufacturer_id: "" as string | number, material: "", color_name: "", price_ref: "", net_weight_g: "1000", net_volume_ml: "", density: "1.24" })

async function load() {
  mats.value = await $fetch("/api/materials")
  settings.value = await $fetch("/api/settings").catch(() => ({}))
}
onMounted(load)

const stockByTab = computed(() => (mats.value?.stock ?? []).filter((s) => s.technology === tab.value && !s.archived))
const productsByTab = computed(() => (mats.value?.products ?? []).filter((p) => p.technology === tab.value))

function needsDrying(s: StockRow): boolean {
  if (!s.opened_at || s.archived) return false
  const days = Number(settings.value.dry_days ?? 30)
  const opened = new Date(s.opened_at).getTime()
  return Date.now() - opened > days * 86400_000
}

async function updateRemaining(id: number) {
  const value = prompt(t("materials.promptRemaining"))
  if (value == null || value === "") return
  await $fetch(`/api/materials/stock/${id}`, { method: "PATCH", body: { remaining: Number(value) } })
  await load()
}

async function archive(id: number) {
  await $fetch(`/api/materials/stock/${id}`, { method: "PATCH", body: { archived: true } })
  await load()
}

async function addProduct() {
  await $fetch("/api/materials/products", {
    method: "POST",
    body: {
      technology: tab.value,
      manufacturer_id: productForm.manufacturer_id || null,
      material: productForm.material,
      color_name: productForm.color_name || null,
      price_ref: productForm.price_ref ? Number(productForm.price_ref) : null,
      density: Number(productForm.density),
      net_weight_g: tab.value === "filament" ? Number(productForm.net_weight_g) : null,
      net_volume_ml: tab.value === "resine" && productForm.net_volume_ml ? Number(productForm.net_volume_ml) : null,
    },
  })
  showAddProduct.value = false
  await load()
}

async function addStock(productId: number) {
  const remaining = prompt(t("materials.promptAddStock"))
  if (!remaining) return
  await $fetch("/api/materials/stock", { method: "POST", body: { product_id: productId, remaining: Number(remaining), opened_at: new Date().toISOString().slice(0, 10) } })
  await load()
}
const full = (s: StockRow) => (s.technology === "filament" ? s.net_weight_g : s.net_volume_ml) || 1000
const left = (s: StockRow) => Math.max(0, Math.min(1, s.remaining / full(s)))
const color = (hex: string | null) => (hex ? `#${hex.replace("#", "").slice(0, 6)}` : null)
const unit = computed(() => (tab.value === "filament" ? "g" : "ml"))
</script>

<template>
  <main v-if="mats">
    <div class="head">
      <h1>{{ t("materials.title") }}</h1>
      <span class="seg" role="group" :aria-label="t('materials.title')">
        <button :aria-pressed="tab === 'filament'" @click="tab = 'filament'">{{ t("materials.tabFilament") }}</button>
        <button :aria-pressed="tab === 'resine'" @click="tab = 'resine'">{{ t("materials.tabResine") }}</button>
      </span>
    </div>

    <div v-if="!stockByTab.length" class="blank"><strong>{{ t("materials.blank") }}</strong>{{ t("materials.emptyStock") }}</div>
    <ul v-else class="stock">
      <li v-for="s in stockByTab" :key="s.id" :class="{ here: highlightedStock === s.id }">
        <span class="disc" :class="[tab, { unknown: !color(s.color_hex) }]" :style="{ '--c': color(s.color_hex) ?? 'var(--panel-2)' }" aria-hidden="true" />
        <div>
          <strong>{{ s.material }} {{ s.color_name }}</strong>
          <span class="muted small">{{ [s.manufacturer_name, s.location].filter(Boolean).join(", ") }}</span>
          <span class="gauge"><i :class="{ low: left(s) < 0.2 }" :style="{ width: `${left(s) * 100}%` }" /></span>
          <span class="num"><strong>{{ Math.round(s.remaining) }}</strong> / {{ full(s) }} {{ unit }}</span>
          <span class="small muted">{{ s.opened_at ? `${t("materials.thOpenedSince")} ${s.opened_at}` : t("materials.neverOpened") }} <span v-if="needsDrying(s)" class="badge warn">{{ t("materials.needsDrying") }}</span></span>
          <span class="acts"><button @click="updateRemaining(s.id)">{{ t("materials.weigh") }}</button><a :href="`/api/materials/stock/${s.id}/qr`" target="_blank" rel="noopener">{{ t("materials.qr") }}</a><button class="ghost" @click="archive(s.id)">{{ t("materials.archiveBtn") }}</button></span>
        </div>
      </li>
    </ul>

    <div class="head second"><h2>{{ t("materials.productsTitle") }}</h2><button @click="showAddProduct = !showAddProduct">{{ t("materials.newProduct") }}</button></div>
    <form v-if="showAddProduct" class="panel add" @submit.prevent="addProduct">
      <select v-model="productForm.manufacturer_id" :aria-label="t('materials.manufacturerPlaceholder')"><option value="">{{ t("materials.manufacturerPlaceholder") }}</option><option v-for="m in mats.manufacturers" :key="m.id" :value="m.id">{{ m.name }}</option></select>
      <input v-model="productForm.material" required :placeholder="t('materials.materialPlaceholder')" :aria-label="t('materials.materialPlaceholder')" />
      <input v-model="productForm.color_name" :placeholder="t('materials.colorPlaceholder')" :aria-label="t('materials.colorPlaceholder')" />
      <input v-model="productForm.price_ref" type="number" step="0.01" :placeholder="tab === 'filament' ? t('materials.pricePerKg') : t('materials.bottlePrice')" :aria-label="t('materials.pricePerKg')" />
      <template v-if="tab === 'filament'">
        <input v-model="productForm.net_weight_g" type="number" :placeholder="t('materials.netWeight')" :aria-label="t('materials.netWeight')" />
        <input v-model="productForm.density" type="number" step="0.01" :placeholder="t('materials.density')" :aria-label="t('materials.density')" />
      </template>
      <input v-else v-model="productForm.net_volume_ml" type="number" :placeholder="t('materials.netVolume')" :aria-label="t('materials.netVolume')" />
      <button class="primary">{{ t("common.add") }}</button>
    </form>
    <div v-if="productsByTab.length" class="panel">
      <table>
        <thead><tr><th>{{ t("materials.thProduct") }}</th><th>{{ t("materials.thTotalInStock") }}</th><th></th></tr></thead>
        <tbody>
          <tr v-for="p in productsByTab" :key="p.id">
            <td><i class="dot" :style="{ background: color(p.color_hex) ?? 'var(--panel-2)' }" />{{ p.material }} {{ p.color_name ?? "" }} <span class="muted">{{ p.manufacturer_name }}</span></td>
            <td class="num">{{ Math.round(p.total_remaining) }} {{ unit }}</td>
            <td style="text-align: right"><button @click="addStock(p.id)">{{ t("materials.addSpool") }}</button></td>
          </tr>
        </tbody>
      </table>
    </div>
  </main>
  <main v-else><p class="muted">{{ t("common.loading") }}</p></main>
</template>

<style scoped>
.head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.8rem; margin-bottom: 1.2rem; }
.head h1, .head h2 { margin: 0; }
.second { margin-top: 2.2rem; }
.stock { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(21rem, 100%), 1fr)); gap: 0.8rem; }
.stock li { display: grid; grid-template-columns: 6.2rem minmax(0, 1fr); gap: 1.1rem; background: var(--panel); border-radius: var(--r-l); padding: 1rem; }
.stock li.here { outline: 3px solid var(--accent); }
.stock li > div { display: grid; gap: 0.22rem; }
.disc { width: 6.2rem; aspect-ratio: 1; border-radius: 50%; border: 1px solid var(--border); }
.disc.filament { background: radial-gradient(circle, var(--panel) 0 17%, var(--muted) 17.5% 19%, var(--panel-2) 19.5% 30%, var(--c) 30.5% 88%, var(--panel-2) 88.5%); }
.disc.resine { border-radius: 14% 14% 8% 8%; background: linear-gradient(var(--panel-2) 0 22%, var(--c) 22.5%); }
.gauge { height: 6px; background: var(--panel-2); border-radius: var(--r-s); overflow: hidden; margin-top: 0.4rem; }
.gauge i { display: block; height: 100%; background: var(--accent); }
.gauge .low { background: var(--bad); }
.acts { display: flex; align-items: center; gap: 0.7rem; margin-top: 0.5rem; }
.acts button { padding: 0.28rem 0.6rem; }
.add { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 0.6rem; }
.dot { display: inline-block; width: 0.9rem; height: 0.9rem; border-radius: 50%; border: 1px solid var(--border); margin-right: 0.6rem; vertical-align: -2px; }
</style>
