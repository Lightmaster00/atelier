import { getDb } from "~~/shared/db"

/** Ajoute une bobine ou une bouteille physique au stock. */
export default defineEventHandler(async (event) => {
  const body = await readBody<{
    product_id: number; remaining: number; price_paid?: number; bought_at?: string;
    opened_at?: string | null; location?: string; lot?: string; spoolman_id?: string
  }>(event)
  if (!body.product_id || body.remaining == null) throw createError({ statusCode: 400, statusMessage: "product_id et remaining requis" })
  const db = getDb()

  // Réimport sans doublon : une spoolman_id existante est mise à jour.
  if (body.spoolman_id) {
    const existing = db.prepare("SELECT id FROM stock_items WHERE spoolman_id = ?").get(body.spoolman_id) as { id: number } | undefined
    if (existing) {
      db.prepare("UPDATE stock_items SET remaining = ?, price_paid = ?, location = ?, archived = 0 WHERE id = ?")
        .run(body.remaining, body.price_paid ?? null, body.location ?? null, existing.id)
      return { ok: true, id: existing.id, updated: true }
    }
  }

  const r = db
    .prepare(
      `INSERT INTO stock_items (product_id, remaining, price_paid, bought_at, opened_at, location, lot, spoolman_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(body.product_id, body.remaining, body.price_paid ?? null, body.bought_at ?? null,
      body.opened_at ?? null, body.location ?? null, body.lot ?? null, body.spoolman_id ?? null)
  return { ok: true, id: Number(r.lastInsertRowid) }
})