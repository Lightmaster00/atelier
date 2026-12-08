import { getDb } from "~~/shared/db"
import { parseSpoolmanFile } from "~~/shared/spoolman"

/**
 * Import Spoolman sans instance accessible : dépôt d'un export CSV ou JSON.
 * Mêmes règles que l'import API : réimport sans doublon (spoolman_id gardé),
 * fabricants et produits créés à la volée. Parseurs dans shared/spoolman.ts.
 */
export default defineEventHandler(async (event) => {
  const parts = await readMultipartFormData(event)
  const file = parts?.find((p) => p.name === "file" && p.data && p.filename)
  if (!file) throw createError({ statusCode: 400, statusMessage: "fichier requis (champ « file »)" })

  let spools
  try {
    spools = parseSpoolmanFile(file.data!.toString("utf8"), file.filename!)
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