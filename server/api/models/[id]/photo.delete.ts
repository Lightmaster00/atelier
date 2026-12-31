import { rmSync } from "node:fs"
import path from "node:path"
import { getDb } from "~~/shared/db"
import { photoJob } from "~~/shared/photos"
import { scanOne } from "../../../../robot/inventory"

/** “Not this one”: takes back a photo the robot found, and only that one. It is not looked for again. */
export default defineEventHandler((event) => {
  const id = Number(getRouterParam(event, "id"))
  const db = getDb()
  const m = db.prepare("SELECT path FROM models WHERE id = ? AND missing_since IS NULL").get(id) as { path: string } | undefined
  const job = photoJob(db, id)
  if (!m || job?.status !== "found" || !job.file || path.basename(job.file) !== job.file) throw createError({ statusCode: 404, statusMessage: "no photo from the robot" })
  rmSync(path.join(m.path, job.file), { force: true })
  scanOne(m.path)
  db.prepare("UPDATE photo_jobs SET status = 'refused', file = NULL, checked_at = datetime('now') WHERE model_id = ?").run(id)
  return { ok: true }
})
