import { getDb } from "~~/shared/db"

/** Updates a spool/bottle: remaining amount (weighing), location, archiving. */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  const body = await readBody<{ remaining?: number; location?: string; opened_at?: string | null; archived?: boolean }>(event)
  const db = getDb()
  const sets: string[] = []
  const values: unknown[] = []
  if (body.remaining != null) { sets.push("remaining = ?"); values.push(body.remaining) }
  if (body.location !== undefined) { sets.push("location = ?"); values.push(body.location) }
  if (body.opened_at !== undefined) { sets.push("opened_at = ?"); values.push(body.opened_at) }
  if (body.archived !== undefined) { sets.push("archived = ?"); values.push(body.archived ? 1 : 0) }
  if (sets.length === 0) throw createError({ statusCode: 400, statusMessage: "nothing to update" })
  const result = db.prepare(`UPDATE stock_items SET ${sets.join(", ")} WHERE id = ?`).run(...values, id)
  if (result.changes === 0) throw createError({ statusCode: 404 })
  return { ok: true }
})