import { getDb } from "~~/shared/db"

/** Supprime une imprimante (et ses préréglages en cascade). */
export default defineEventHandler((event) => {
  const id = Number(getRouterParam(event, "id"))
  const result = getDb().prepare("DELETE FROM printers WHERE id = ?").run(id)
  if (result.changes === 0) throw createError({ statusCode: 404 })
  return { ok: true }
})