import { getDb } from "~~/shared/db"
import { summarize, summaryContext } from "~~/shared/summary"

/** Shortlisted models with what is needed to compare them. `?ids=1` returns the ids only. */
export default defineEventHandler((event) => {
  const db = getDb()
  if (getQuery(event).ids) return (db.prepare("SELECT model_id FROM shortlist").all() as Array<{ model_id: number }>).map((r) => r.model_id)
  const rows = db.prepare(
    `SELECT m.id, m.name, m.license, m.creator, m.type, m.render, m.cover, s.added_at
     FROM shortlist s JOIN models m ON m.id = s.model_id WHERE m.missing_since IS NULL ORDER BY s.added_at, m.id`,
  ).all() as Array<{ id: number; cover: string | null; render: string | null }>
  const context = summaryContext(db)
  return rows.map(({ cover, render, ...m }) => ({
    ...m,
    cover_url: thumbUrl(cover),
    render_url: drawingUrl(render),
    summary: summarize(db, m.id, context),
  }))
})
