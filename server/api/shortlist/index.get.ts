import path from "node:path"
import { getDb } from "~~/shared/db"
import { summarize, summaryContext } from "~~/shared/summary"

/** Shortlisted models with what is needed to compare them. `?ids=1` returns the ids only. */
export default defineEventHandler((event) => {
  const db = getDb()
  if (getQuery(event).ids) return (db.prepare("SELECT model_id FROM shortlist").all() as Array<{ model_id: number }>).map((r) => r.model_id)
  const rows = db.prepare(
    `SELECT m.id, m.name, m.license, m.creator, m.type, m.path, m.render, s.added_at,
            (SELECT f.rel_path FROM model_files f WHERE f.model_id = m.id AND f.is_image = 1 ORDER BY f.rel_path LIMIT 1) AS cover
     FROM shortlist s JOIN models m ON m.id = s.model_id WHERE m.missing_since IS NULL ORDER BY s.added_at, m.id`,
  ).all() as Array<{ id: number; path: string; cover: string | null; render: string | null }>
  const context = summaryContext(db)
  const root = path.resolve(process.env.ATELIER_LIBRARY_PATH ?? "")
  return rows.map(({ cover, render, path: dir, ...m }) => ({
    ...m,
    cover_url: cover ? `/api/file?path=${encodeURIComponent(path.relative(root, path.join(dir, cover)))}` : null,
    render_url: render ? `/api/preview/${render}` : null,
    summary: summarize(db, m.id, context),
  }))
})
