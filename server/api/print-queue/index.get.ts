import { getDb } from "~~/shared/db"
import { listQueue } from "~~/shared/print-queue"

/** The print queue: printing, then to print, then done. */
export default defineEventHandler(() => {
  const db = getDb()
  const picture = db.prepare("SELECT render, license, cover FROM models WHERE id = ?")
  return listQueue(db).map((q) => {
    const p = picture.get(q.model_id) as { render: string | null; license: string | null; cover: string | null }
    return { ...q, license: p.license, cover: thumbUrl(p.cover), drawing: drawingUrl(p.render) }
  })
})
