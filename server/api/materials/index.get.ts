import { getDb } from "~~/shared/db"

/** Tout le stock : fabricants, produits, bobines/bouteilles (avec produit joint). */
export default defineEventHandler(() => {
  const db = getDb()
  return {
    manufacturers: db.prepare("SELECT * FROM manufacturers ORDER BY name").all(),
    products: db
      .prepare(
        `SELECT p.*, m.name AS manufacturer_name,
                (SELECT COALESCE(SUM(s.remaining), 0) FROM stock_items s WHERE s.product_id = p.id AND s.archived = 0) AS total_remaining
         FROM products p LEFT JOIN manufacturers m ON m.id = p.manufacturer_id
         ORDER BY p.technology, p.material`,
      )
      .all(),
    stock: db
      .prepare(
        `SELECT s.*, p.material, p.color_name, p.color_hex, p.technology, p.net_weight_g, p.net_volume_ml, m.name AS manufacturer_name
         FROM stock_items s JOIN products p ON p.id = s.product_id
         LEFT JOIN manufacturers m ON m.id = p.manufacturer_id
         ORDER BY s.archived, s.opened_at DESC`,
      )
      .all(),
  }
})