import { getDb } from "~~/shared/db"

/** Supprime un préréglage. */
export default defineEventHandler((event) => {
  const id = Number(getRouterParam(event, "id"))
  const result = getDb().prepare("DELETE FROM presets WHERE id = ?").run(id)
  if (result.changes === 0) throw createError({ statusCode: 404 })
  return { ok: true }
})