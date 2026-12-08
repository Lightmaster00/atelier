<script setup lang="ts">
interface StockRow { id: number; remaining: number; product_id: number; technology: string; material: string; color_name: string | null; manufacturer_name: string | null; opened_at: string | null; location: string | null; archived: number; price_paid: number | null }
interface ProductRow { id: number; technology: string; material: string; color_name: string | null; total_remaining: number }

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
  const value = prompt("Restant actuel (g ou ml) :")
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
  const remaining = prompt("Quantité restante (g ou ml) :")
  if (!remaining) return
  await $fetch("/api/materials/stock", { method: "POST", body: { product_id: productId, remaining: Number(remaining), opened_at: new Date().toISOString().slice(0, 10) } })
  await load()
}
</script>

<template>
  <main v-if="mats">
    <h1>Matériaux</h1>

    <div style="display: flex; gap: 0.5rem; margin-bottom: 1rem">
      <button :class="{ primary: tab === 'filament' }" @click="tab = 'filament'">Filament</button>
      <button :class="{ primary: tab === 'resine' }" @click="tab = 'resine'">Résine</button>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">Stock ({{ stockByTab.length }})</h2>
      <table v-if="stockByTab.length">
        <thead><tr><th>Produit</th><th>Restant</th><th>Ouvert depuis</th><th>Emplacement</th><th></th></tr></thead>
        <tbody>
          <tr v-for="s in stockByTab" :key="s.id" :style="highlightedStock === s.id ? 'background: var(--panel-2); outline: 1px solid var(--accent)' : ''">
            <td>{{ s.manufacturer_name }} {{ s.material }} <span v-if="s.color_name" class="muted">{{ s.color_name }}</span></td>
            <td><strong>{{ Math.round(s.remaining) }}</strong> {{ tab === "filament" ? "g" : "ml" }}</td>
            <td>
              {{ s.opened_at ?? "non ouverte" }}
              <span v-if="needsDrying(s)" class="badge warn">à sécher</span>
            </td>
            <td class="muted">{{ s.location ?? "—" }}</td>
            <td style="white-space: nowrap">
              <button @click="updateRemaining(s.id)">Pesée</button>
              <a :href="`/api/materials/stock/${s.id}/qr`" target="_blank" rel="noopener"><button>QR</button></a>
              <button class="danger" @click="archive(s.id)">archiver</button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">Aucune bobine ni bouteille. Import Spoolman depuis Réglages, ou ajout manuel ci-dessous.</p>
    </div>

    <div class="panel">
      <h2 style="margin-top: 0">Produits</h2>
      <table v-if="productsByTab.length">
        <thead><tr><th>Produit</th><th>Total en stock</th><th></th></tr></thead>
        <tbody>
          <tr v-for="p in productsByTab" :key="p.id">
            <td>{{ p.material }} <span class="muted">{{ p.color_name ?? "" }}</span></td>
            <td>{{ Math.round(p.total_remaining) }} {{ tab === "filament" ? "g" : "ml" }}</td>
            <td><button @click="addStock(p.id)">+ bobine/bouteille</button></td>
          </tr>
        </tbody>
      </table>
      <button style="margin-top: 0.6rem" @click="showAddProduct = !showAddProduct">Nouveau produit</button>

      <div v-if="showAddProduct" class="panel" style="margin-top: 0.8rem">
        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap">
          <select v-model="productForm.manufacturer_id">
            <option value="">Fabricant…</option>
            <option v-for="m in mats.manufacturers" :key="m.id" :value="m.id">{{ m.name }}</option>
          </select>
          <input v-model="productForm.material" placeholder="Matière (PLA, ABS-like…)" />
          <input v-model="productForm.color_name" placeholder="Couleur" />
          <input v-model="productForm.price_ref" type="number" step="0.01" :placeholder="tab === 'filament' ? 'Prix / kg' : 'Prix bouteille'" style="width: 130px" />
          <template v-if="tab === 'filament'">
            <input v-model="productForm.net_weight_g" type="number" placeholder="Poids net (g)" style="width: 130px" />
            <input v-model="productForm.density" type="number" step="0.01" placeholder="Densité" style="width: 100px" />
          </template>
          <input v-else v-model="productForm.net_volume_ml" type="number" placeholder="Volume net (ml)" style="width: 130px" />
          <button class="primary" @click="addProduct">Ajouter</button>
        </div>
      </div>
    </div>
  </main>
  <main v-else><p style="padding: 2rem">Chargement…</p></main>
</template>