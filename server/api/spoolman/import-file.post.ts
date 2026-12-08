import { getDb } from "~~/shared/db"

/**
 * Import Spoolman sans instance accessible : dépôt d'un export CSV ou JSON.
 * Mêmes règles que l'import API : réimport sans doublon (spoolman_id gardé),
 * fabricants et produits créés à la volée.
 */

interface ParsedSpool {
  spoolmanId?: string
  material: string
  colorName?: string
  manufacturer?: string
  remaining: number
  pricePaid?: number
  location?: string
}

function num(v: unknown): number | undefined {
  if (v == null || v === "") return undefined
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."))
  return Number.isFinite(n) ? n : undefined
}

/** Export JSON Spoolman (tableau de bobines, champs imbriqués ou plats). */
function parseJson(text: string): ParsedSpool[] {
  const data = JSON.parse(text)
  const rows = Array.isArray(data) ? data : Array.isArray(data.spools) ? data.spools : []
  const out: ParsedSpool[] = []
  for (const r of rows as Array<Record<string, any>>) {
    const remaining = num(r.remaining_weight ?? r.remaining ?? r.weight_remaining)
    if (remaining == null) continue
    const filament = r.filament ?? {}
    out.push({
      spoolmanId: r.id != null ? String(r.id) : undefined,
      material: String(filament.name ?? r.material ?? r.name ?? "Inconnu"),
      colorName: filament.color ?? r.color ?? undefined,
      manufacturer: filament.external_spool?.name ?? filament.vendor ?? r.manufacturer ?? undefined,
      remaining,
      pricePaid: num(r.price ?? r.purchase_price),
      location: r.location ?? undefined,
    })
  }
  return out
}

/** CSV : en-têtes courants reconnus (FR/EN), séparateur , ou ; détecté. */
function parseCsv(text: string): ParsedSpool[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "")
  if (lines.length < 2) return []
  const delim = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ";" : ","
  const header = lines[0].split(delim).map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""))
  const idx = (...names: string[]) => header.findIndex((h) => names.some((n) => h === n || h.includes(n)))
  const iMat = idx("material", "matiere", "matière", "filament", "produit")
  const iColor = idx("color", "couleur")
  const iManu = idx("manufacturer", "fabricant", "brand", "vendor", "marque")
  const iRem = idx("remaining", "restant")
  const iPrice = idx("price", "prix")
  const iLoc = idx("location", "emplacement")
  const iId = idx("spoolman_id", "id spoolman")
  if (iMat < 0 || iRem < 0) return []

  const out: ParsedSpool[] = []
  for (const line of lines.slice(1)) {
    const cells = line.split(delim).map((c) => c.trim().replace(/^"|"$/g, ""))
    const remaining = num(cells[iRem])
    if (remaining == null) continue
    out.push({
      spoolmanId: iId >= 0 && cells[iId] ? cells[iId] : undefined,
      material: cells[iMat] || "Inconnu",
      colorName: iColor >= 0 ? cells[iColor] || undefined : undefined,
      manufacturer: iManu >= 0 ? cells[iManu] || undefined : undefined,
      remaining,
      pricePaid: num(cells[iPrice]),
      location: iLoc >= 0 ? cells[iLoc] || undefined : undefined,
    })
  }
  return out
}

export default defineEventHandler(async (event) => {
  const parts = await readMultipartFormData(event)
  const file = parts?.find((p) => p.name === "file" && p.data && p.filename)
  if (!file) throw createError({ statusCode: 400, statusMessage: "fichier requis (champ « file »)" })

  const text = file.data!.toString("utf8")
  let spools: ParsedSpool[]
  try {
    const trimmed = text.trimStart()
    spools = /\.json$/i.test(file.filename!) || trimmed.startsWith("[") || trimmed.startsWith("{")
      ? parseJson(text)
      : parseCsv(text)
  } catch {
    throw createError({ statusCode: 400, statusMessage: "fichier illisible (CSV ou JSON attendu)" })
  }
  if (spools.length === 0) throw createError({ statusCode: 400, statusMessage: "aucune bobine reconnue dans le fichier" })

  const db = getDb()
  let productsCreated = 0
  let imported = 0
  let updated = 0

  for (const s of spools) {
    // Fabricant
    let manufacturerId: number | null = null
    if (s.manufacturer) {
      const m = db.prepare("SELECT id FROM manufacturers WHERE name = ?").get(s.manufacturer) as { id: number } | undefined
      if (m) manufacturerId = m.id
      else {
        const r = db.prepare("INSERT INTO manufacturers (name) VALUES (?)").run(s.manufacturer)
        manufacturerId = Number(r.lastInsertRowid)
      }
    }

    // Produit : dédupliqué par fabricant + matière + couleur.
    let product = db
      .prepare(
        "SELECT id FROM products WHERE technology = 'filament' AND material = ? AND color_name IS ? AND manufacturer_id IS ?",
      )
      .get(s.material, s.colorName ?? null, manufacturerId) as { id: number } | undefined
    if (!product) {
      const r = db
        .prepare("INSERT INTO products (manufacturer_id, technology, material, color_name) VALUES (?, 'filament', ?, ?)")
        .run(manufacturerId, s.material, s.colorName ?? null)
      product = { id: Number(r.lastInsertRowid) }
      productsCreated++
    }

    // Bobine : upsert par spoolman_id si présent, sinon insertion.
    if (s.spoolmanId) {
      const existing = db.prepare("SELECT id FROM stock_items WHERE spoolman_id = ?").get(s.spoolmanId) as
        | { id: number }
        | undefined
      if (existing) {
        db.prepare(
          "UPDATE stock_items SET remaining = ?, price_paid = COALESCE(?, price_paid), location = COALESCE(?, location) WHERE id = ?",
        ).run(s.remaining, s.pricePaid ?? null, s.location ?? null, existing.id)
        updated++
        continue
      }
    }
    db.prepare("INSERT INTO stock_items (product_id, remaining, price_paid, location, spoolman_id) VALUES (?, ?, ?, ?, ?)")
      .run(product.id, s.remaining, s.pricePaid ?? null, s.location ?? null, s.spoolmanId ?? null)
    imported++
  }

  return { ok: true, imported, updated, productsCreated }
})