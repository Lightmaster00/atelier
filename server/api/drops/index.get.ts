import { getDb } from "~~/shared/db"

/** Last drops, newest first, with the model each one became. */
export default defineEventHandler(() => {
  const db = getDb()
  const rows = db.prepare(
    `SELECT d.id, d.name, d.status, d.note, d.model_id, d.source_path IS NOT NULL AS from_folder, d.created_at, d.finished_at,
            m.name AS model_name, m.license, m.creator, m.cover, m.render, m.path
     FROM drops d LEFT JOIN models m ON m.id = d.model_id WHERE d.status != 'ignored'
     ORDER BY d.status IN ('uploading', 'waiting', 'working', 'duplicate', 'failed') DESC, d.id DESC LIMIT 60`,
  ).all() as Array<Record<string, unknown> & { cover: string | null; render: string | null }>
  return {
    arrivals: !!process.env.ATELIER_ARRIVEE_PATH,
    drops: rows.map(({ cover, render, ...r }) => ({ ...r, cover: thumbUrl(cover), drawing: drawingUrl(render) })),
  }
})
