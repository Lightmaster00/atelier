<script setup lang="ts">
interface StockRow { id: number; remaining: number; product_id: number; technology: string; material: string; color_name: string | null; manufacturer_name: string | null; opened_at: string | null; location: string | null; archived: number; price_paid: number | null }
interface ProductRow { id: number; technology: string; material: string; color_name: string | null; total_remaining: number }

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

const stockByTab = computed(() => (mats.value?.stock ?? []).filter((s) => s.technology === tab.value))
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
</script>

<template>
  <main v-if="mats">
    <h1>{{ t("materials.title") }}</h1>

    <div style="display: flex; gap: 0.5rem; margin-bottom: 1rem">
      <button :class="{ primary: tab === 'filament' }" @click="tab = 'filament'">{{ t("materials.tabFilament") }}</button>
      <button :class="{ primary: tab === 'resine' }" @click="tab = 'resine'">{{ t("materials.tabResine") }}</button>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">{{ t("materials.stockTitle", { n: stockByTab.length }) }}</h2>
      <table v-if="stockByTab.length">
        <thead><tr><th>{{ t("materials.thProduct") }}</th><th>{{ t("materials.thRemaining") }}</th><th>{{ t("materials.thOpenedSince") }}</th><th>{{ t("materials.thLocation") }}</th><th></th></tr></thead>
        <tbody>
          <tr v-for="s in stockByTab" :key="s.id" :style="highlightedStock === s.id ? 'background: var(--panel-2); outline: 1px solid var(--accent)' : ''">
            <td>{{ s.manufacturer_name }} {{ s.material }} <span v-if="s.color_name" class="muted">{{ s.color_name }}</span></td>
            <td><strong>{{ Math.round(s.remaining) }}</strong> {{ tab === "filament" ? "g" : "ml" }}</td>
            <td>
              {{ s.opened_at ?? t("materials.neverOpened") }}
              <span v-if="needsDrying(s)" class="badge warn">{{ t("materials.needsDrying") }}</span>
            </td>
            <td class="muted">{{ s.location ?? "—" }}</td>
            <td style="white-space: nowrap">
              <button @click="updateRemaining(s.id)">{{ t("materials.weigh") }}</button>
              <a :href="`/api/materials/stock/${s.id}/qr`" target="_blank" rel="noopener"><button>{{ t("materials.qr") }}</button></a>
              <button class="danger" @click="archive(s.id)">{{ t("materials.archiveBtn") }}</button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">{{ t("materials.emptyStock") }}</p>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">{{ t("materials.productsTitle") }}</h2>
      <table v-if="productsByTab.length">
        <thead><tr><th>{{ t("materials.thProduct") }}</th><th>{{ t("materials.thTotalInStock") }}</th><th></th></tr></thead>
        <tbody>
          <tr v-for="p in productsByTab" :key="p.id">
            <td>{{ p.material }} <span class="muted">{{ p.color_name ?? "" }}</span></td>
            <td>{{ Math.round(p.total_remaining) }} {{ tab === "filament" ? "g" : "ml" }}</td>
            <td><button @click="addStock(p.id)">{{ t("materials.addSpool") }}</button></td>
          </tr>
        </tbody>
      </table>
      <button style="margin-top: 0.6rem" @click="showAddProduct = !showAddProduct">{{ t("materials.newProduct") }}</button>

      <div v-if="showAddProduct" class="panel" style="margin-top: 0.8rem">
        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap">
          <select v-model="productForm.manufacturer_id">
            <option value="">{{ t("materials.manufacturerPlaceholder") }}</option>
            <option v-for="m in mats.manufacturers" :key="m.id" :value="m.id">{{ m.name }}</option>
          </select>
          <input v-model="productForm.material" :placeholder="t('materials.materialPlaceholder')" />
          <input v-model="productForm.color_name" :placeholder="t('materials.colorPlaceholder')" />
          <input v-model="productForm.price_ref" type="number" step="0.01" :placeholder="tab === 'filament' ? t('materials.pricePerKg') : t('materials.bottlePrice')" style="width: 130px" />
          <template v-if="tab === 'filament'">
            <input v-model="productForm.net_weight_g" type="number" :placeholder="t('materials.netWeight')" style="width: 130px" />
            <input v-model="productForm.density" type="number" step="0.01" :placeholder="t('materials.density')" style="width: 100px" />
          </template>
          <input v-else v-model="productForm.net_volume_ml" type="number" :placeholder="t('materials.netVolume')" style="width: 130px" />
          <button class="primary" @click="addProduct">{{ t("common.add") }}</button>
        </div>
      </div>
    </div>
  </main>
  <main v-else><p style="padding: 2rem">{{ t("common.loading") }}</p></main>
</template>