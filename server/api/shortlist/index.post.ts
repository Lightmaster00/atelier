import { getDb } from "~~/shared/db"

/** Adds a model to the shortlist (shared by the household). */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ model_id?: unknown }>(event).catch(() => null)
  const id = Number(body?.model_id)
  const db = getDb()
  if (!Number.isInteger(id) || !db.prepare("SELECT 1 FROM models WHERE id = ?").get(id)) throw createError({ statusCode: 404, statusMessage: "model not found" })
  db.prepare("INSERT OR IGNORE INTO shortlist (model_id, added_by) VALUES (?, ?)").run(id, event.context.user?.id ?? null)
  return { ok: true }
})
