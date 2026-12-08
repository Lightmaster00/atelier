import { getDb } from "~~/shared/db"

/**
 * Enregistre une impression (« J'ai imprimé ça ») : reprend l'estimation,
 * déduit le stock de la bobine/bouteille choisie.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<{
    model_id?: number; variant_id?: number | null; printer_id?: number | null; preset_id?: number | null;
    stock_item_id?: number | null; pieces?: Array<{ fileId: number; relPath: string }>;
    est_time_min?: number; est_amount?: number; cost?: number;
    result?: string; cause?: string; notes?: string
  }>(event)

  const db = getDb()
  const r = db
    .prepare(
      `INSERT INTO prints (model_id, variant_id, printer_id, preset_id, stock_item_id, pieces_json, est_time_min, est_amount, cost, result, cause, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      body.model_id ?? null, body.variant_id ?? null, body.printer_id ?? null, body.preset_id ?? null,
      body.stock_item_id ?? null, JSON.stringify(body.pieces ?? []),
      body.est_time_min ?? null, body.est_amount ?? null, body.cost ?? null,
      body.result ?? "reussi", body.cause ?? null, body.notes ?? null,
    )

  // Déduction du stock (quantité consommée = estimation).
  if (body.stock_item_id && body.est_amount) {
    db.prepare("UPDATE stock_items SET remaining = MAX(0, remaining - ?), opened_at = COALESCE(opened_at, date('now')) WHERE id = ?")
      .run(body.est_amount, body.stock_item_id)
  }

  return { ok: true, id: Number(r.lastInsertRowid) }
})