import { getDb } from "~~/shared/db"

/**
 * Import Spoolman (V1) : on colle l'adresse de l'instance, l'appli lit son
 * API and imports manufacturers, products and spools. Re-import without duplicates:
 * the Spoolman id is kept on every spool and every product.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ url: string }>(event)
  if (!body.url) throw createError({ statusCode: 400, statusMessage: "url requise" })
  const base = body.url.replace(/\/+$/, "")
  const db = getDb()

  let filaments: Array<Record<string, any>>
  let spools: Array<Record<string, any>>
  try {
    const [fRes, sRes] = await Promise.all([fetch(`${base}/api/v1/filaments`), fetch(`${base}/api/v1/spools`)])
    if (!fRes.ok || !sRes.ok) throw new Error(`Spoolman replied ${fRes.status}/${sRes.status}`)
    filaments = (await fRes.json()) as Array<Record<string, any>>
    spools = (await sRes.json()) as Array<Record<string, any>>
  } catch (err) {
    throw createError({ statusCode: 502, statusMessage: `Instance Spoolman injoignable : ${(err as Error).message}` })
  }

  // Correlation column on the products side (created once).
  try {
    db.exec("ALTER TABLE products ADD COLUMN spoolman_filament_id TEXT")
  } catch { /* already there */ }

  let productsCreated = 0
  const productByFilamentId = new Map<number, number>()

  for (const f of filaments) {
    const vendorName = f.external_spool?.name ?? "Spoolman"
    let manufacturer = db.prepare("SELECT id FROM manufacturers WHERE name = ?").get(vendorName) as { id: number } | undefined
    if (!manufacturer) {
      const r = db.prepare("INSERT INTO manufacturers (name, website) VALUES (?, ?)").run(vendorName, f.external_spool?.sdpa2_url ?? null)
      manufacturer = { id: Number(r.lastInsertRowid) }
    }
    let product = db.prepare("SELECT id FROM products WHERE spoolman_filament_id = ?").get(String(f.id)) as { id: number } | undefined
    if (!product) {
      const r = db
        .prepare(
          `INSERT INTO products (manufacturer_id, technology, material, subtype, color_name, price_ref, density, net_weight_g, spoolman_filament_id)
           VALUES (?, 'filament', ?, NULL, ?, ?, ?, ?, ?)`,
        )
        .run(
          manufacturer.id, f.name ?? "Inconnu", f.color ?? null,
          f.price_per_kg != null ? f.price_per_kg / 1000 : null, // € par g
          f.density ?? 1.24, f.weight ?? f.spool_weight ?? 1000, String(f.id),
        )
      product = { id: Number(r.lastInsertRowid) }
      productsCreated++
    }
    productByFilamentId.set(f.id, product.id)
  }

  let spoolsImported = 0
  let spoolsUpdated = 0
  for (const s of spools) {
    const productId = productByFilamentId.get(s.filament_id)
    if (!productId) continue
    const remaining = s.remaining_weight != null ? Number(s.remaining_weight) : null // grammes
    if (remaining == null) continue
    const existing = db.prepare("SELECT id FROM stock_items WHERE spoolman_id = ?").get(String(s.id)) as { id: number } | undefined
    if (existing) {
      db.prepare("UPDATE stock_items SET remaining = ?, archived = ?, location = ? WHERE id = ?")
        .run(remaining, s.archived ? 1 : 0, s.location ?? null, existing.id)
      spoolsUpdated++
    } else {
      db.prepare(
        "INSERT INTO stock_items (product_id, remaining, bought_at, opened_at, location, archived, spoolman_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).run(productId, remaining, s.init_weight != null ? null : null, null, s.location ?? null, s.archived ? 1 : 0, String(s.id))
      spoolsImported++
    }
  }

  return { ok: true, filaments: filaments.length, productsCreated, spoolsImported, spoolsUpdated }
})