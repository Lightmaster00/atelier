import { getDb } from "~~/shared/db"
import { activity } from "~~/shared/chores"
import { listQueue } from "~~/shared/print-queue"

/** What the navigation counts and what the library page opens on. `?counts=1`: the numbers only. */
export default defineEventHandler((event) => {
  const db = getDb()
  const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n
  const shown = "missing_since IS NULL AND held = 0"
  const counts = {
    models: count(`SELECT COUNT(*) AS n FROM models WHERE ${shown}`),
    waiting: count("SELECT COUNT(*) AS n FROM models WHERE missing_since IS NULL AND held = 1"),
    shortlist: count("SELECT COUNT(*) AS n FROM shortlist"),
    queue: count("SELECT COUNT(*) AS n FROM print_queue WHERE status != 'fait'"),
    printers: count("SELECT COUNT(*) AS n FROM printers"),
    drops: count("SELECT COUNT(*) AS n FROM drops WHERE status IN ('duplicate', 'failed')"),
    categories: db.prepare(`SELECT COALESCE(category, '') AS value, COUNT(*) AS count FROM models WHERE ${shown} GROUP BY 1 ORDER BY 2 DESC`).all(),
  }
  if (getQuery(event).counts) return { counts, activity: activity(db) }

  const nsfw = getQuery(event).nsfw === "show" ? "" : "AND m.nsfw = 0"
  const picture = db.prepare(`SELECT cover, render FROM models WHERE id = ?`)
  const withPicture = (id: number) => {
    const p = picture.get(id) as { cover: string | null; render: string | null }
    return { cover: thumbUrl(p.cover), drawing: drawingUrl(p.render) }
  }
  // Added together (a first scan) is not “new”: only what came after counts.
  const recent = db.prepare(
    `SELECT m.id, m.name, m.license, m.creator FROM models m
     WHERE m.${shown.replace(" AND ", " AND m.")} ${nsfw} AND m.added_at > (SELECT datetime(MIN(added_at), '+1 day') FROM models)
     ORDER BY m.added_at DESC, m.id DESC LIMIT 14`,
  ).all() as Array<{ id: number }>
  const total = count("SELECT EXISTS (SELECT 1 FROM model_files WHERE is_image = 0) AS n")
  return {
    counts,
    recent: recent.map((m) => ({ ...m, ...withPicture(m.id) })),
    queue: listQueue(db).filter((q) => q.status !== "fait").slice(0, 4).map((q) => ({ id: q.id, model_id: q.model_id, name: q.model_name, status: q.status, ...withPicture(q.model_id) })),
    shortlist: (db.prepare("SELECT s.model_id AS id, m.name FROM shortlist s JOIN models m ON m.id = s.model_id WHERE m.missing_since IS NULL ORDER BY s.added_at DESC LIMIT 5").all() as Array<{ id: number }>).map((m) => ({ ...m, ...withPicture(m.id) })),
    low_stock: db.prepare(
      `SELECT s.id, s.remaining, p.technology, p.material, p.color_name, p.color_hex FROM stock_items s JOIN products p ON p.id = s.product_id
       WHERE s.archived = 0 AND s.remaining < 0.2 * COALESCE(p.net_weight_g, p.net_volume_ml, 1000) ORDER BY s.remaining LIMIT 3`,
    ).all(),
    drawing_left: total ? count("SELECT COUNT(*) AS n FROM model_files WHERE geometry_done = 0") : 0,
  }
})
