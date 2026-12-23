import { getDb } from "~~/shared/db"

/** Someone is looking at this model: the robot reads its missing parts first. */
export default defineEventHandler((event) => {
  const id = Number(getRouterParam(event, "id"))
  const db = getDb()
  const { left } = db.prepare(
    "SELECT COUNT(*) AS left FROM model_files WHERE model_id = ? AND geometry_done = 0 AND size > 0 AND ext IN ('.stl', '.obj', '.3mf')",
  ).get(id) as { left: number }
  if (left > 0) db.prepare("INSERT OR IGNORE INTO preview_requests (model_id) SELECT id FROM models WHERE id = ?").run(id)
  // Measured but not drawn yet: the way the model stands is only known after that.
  const drawing = db.prepare("SELECT 1 FROM preview_requests WHERE model_id = ?").get(id)
  return { left: left || (drawing ? 1 : 0) }
})
