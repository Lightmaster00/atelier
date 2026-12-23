import { getDb } from "~~/shared/db"

/** None of the propositions: not asked again. */
export default defineEventHandler((event) => {
  const { changes } = getDb().prepare("UPDATE identify_jobs SET status = 'skipped' WHERE model_id = ?").run(Number(getRouterParam(event, "id")))
  if (!changes) throw createError({ statusCode: 404, statusMessage: "model not found" })
  return { ok: true }
})
