import { getDb } from "~~/shared/db"

/** Adds a manufacturer or a product (depending on the presence of `technology`). */
export default defineEventHandler(async (event) => {
  const db = getDb()
  const body = await readBody<Record<string, unknown>>(event)

  if (!body.technology) {
    // Fabricant
    if (!body.name) throw createError({ statusCode: 400, statusMessage: "name requis" })
    const r = db
      .prepare("INSERT INTO manufacturers (name, website, spool_tare_g) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET website = excluded.website")
      .run(body.name, body.website ?? null, body.spool_tare_g ?? null)
    return { ok: true, id: Number(r.lastInsertRowid) }
  }

  // Produit
  if (!body.material) throw createError({ statusCode: 400, statusMessage: "material requis" })
  const r = db
    .prepare(
      `INSERT INTO products (manufacturer_id, technology, material, subtype, color_name, color_hex, price_ref, diameter_mm, density, net_weight_g, net_volume_ml, exposure_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      body.manufacturer_id ?? null, body.technology, body.material, body.subtype ?? null,
      body.color_name ?? null, body.color_hex ?? null, body.price_ref ?? null,
      body.diameter_mm ?? null, body.density ?? 1.24, body.net_weight_g ?? 1000,
      body.net_volume_ml ?? null, body.exposure_ms ?? null,
    )
  return { ok: true, id: Number(r.lastInsertRowid) }
})