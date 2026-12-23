import { getDb } from "~~/shared/db"

export default defineEventHandler((event) => {
  getDb().prepare("DELETE FROM shortlist WHERE model_id = ?").run(Number(getRouterParam(event, "id")))
  return { ok: true }
})
