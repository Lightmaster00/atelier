import { rmSync } from "node:fs"
import { getDb } from "~~/shared/db"
import { dropFolder } from "../../../robot/drops"

/** Forgets a drop. Files sent from the browser go with it; those of the arrival folder and of the library stay. */
export default defineEventHandler((event) => {
  const drop = dropOf(event, "uploading", "failed", "duplicate", "done")
  if (!drop.source_path && drop.status !== "done") rmSync(dropFolder(drop.id), { recursive: true, force: true })
  const db = getDb()
  if (drop.source_path) db.prepare("UPDATE drops SET status = 'ignored' WHERE id = ?").run(drop.id) // or the robot would take it again
  else db.prepare("DELETE FROM drops WHERE id = ?").run(drop.id)
  return { ok: true }
})
