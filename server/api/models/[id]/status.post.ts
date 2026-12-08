import { getDb } from "~~/shared/db"

/**
 * Manual status: “verified complete” or “printed successfully”.
 * It overrides automatic detection. null removes it.
 */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  const body = await readBody<{ manual_status: string | null }>(event)
  const allowed = ["verifie_complet", "imprime_avec_succes", null]
  if (!allowed.includes(body.manual_status as never)) {
    throw createError({ statusCode: 400, statusMessage: "statut invalide" })
  }
  const db = getDb()
  const result = db.prepare("UPDATE models SET manual_status = ? WHERE id = ?").run(body.manual_status, id)
  if (result.changes === 0) throw createError({ statusCode: 404, statusMessage: "model not found" })
  return { ok: true }
})