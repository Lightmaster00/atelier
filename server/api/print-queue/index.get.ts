import { getDb } from "~~/shared/db"
import { listQueue } from "~~/shared/print-queue"

/** The print queue: printing, then to print, then done. */
export default defineEventHandler(() => {
  const db = getDb()
  const picture = db.prepare(`SELECT m.path, m.render, m.license, ${FIRST_IMAGE} AS image FROM models m WHERE m.id = ?`)
  return listQueue(db).map((q) => {
    const p = picture.get(q.model_id) as { path: string; render: string | null; license: string | null; image: string | null }
    return { ...q, license: p.license, cover: coverUrl(p.path, p.image), drawing: drawingUrl(p.render) }
  })
})
