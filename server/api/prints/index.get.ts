import { getDb } from "~~/shared/db"

/** Historique d'impression, filtrable par résultat et imprimante. */
export default defineEventHandler((event) => {
  const query = getQuery(event)
  const db = getDb()
  const where: string[] = []
  const params: unknown[] = []
  if (typeof query.result === "string" && query.result) { where.push("p.result = ?"); params.push(query.result) }
  if (query.printer_id) { where.push("p.printer_id = ?"); params.push(Number(query.printer_id)) }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : ""
  return db
    .prepare(
      `SELECT p.*, m.name AS model_name, pr.name AS printer_name, pr.technology,
              s.remaining IS NOT NULL AS has_stock, st.material, st.color_name
       FROM prints p
       LEFT JOIN models m ON m.id = p.model_id
       LEFT JOIN printers pr ON pr.id = p.printer_id
       LEFT JOIN stock_items s ON s.id = p.stock_item_id
       LEFT JOIN products st ON st.id = s.product_id
       ${clause} ORDER BY p.created_at DESC LIMIT 200`,
    )
    .all(...params)
})