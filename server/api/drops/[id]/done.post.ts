import { getDb } from "~~/shared/db"

/** Everything has been sent: the robot takes over. */
export default defineEventHandler((event) => {
  const drop = dropOf(event, "uploading")
  getDb().prepare("UPDATE drops SET status = 'waiting' WHERE id = ?").run(drop.id)
  return { ok: true }
})
