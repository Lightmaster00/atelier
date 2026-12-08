import { getDb } from "~~/shared/db"

/** Suppression d'un compte (admin) — jamais le sien propre. */
export default defineEventHandler((event) => {
  const user = event.context.user as { id: number; role: string } | undefined
  if (!user || user.role !== "admin") throw createError({ statusCode: 403, statusMessage: "réservé à l'administrateur" })
  const id = Number(getRouterParam(event, "id"))
  if (id === user.id) throw createError({ statusCode: 400, statusMessage: "impossible de supprimer son propre compte" })
  const result = getDb().prepare("DELETE FROM users WHERE id = ?").run(id)
  if (result.changes === 0) throw createError({ statusCode: 404 })
  return { ok: true }
})