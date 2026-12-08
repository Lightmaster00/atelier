import { validateTidy } from "../../../../../robot/arrivee"

/** Valide un rangement proposé (déplacement vérifié, jamais d'écrasement). */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  if (!Number.isFinite(id)) throw createError({ statusCode: 400 })
  const overrides = await readBody<Record<string, string>>(event).catch(() => ({}))
  const result = validateTidy(id, overrides)
  if (!result) throw createError({ statusCode: 404, statusMessage: "entrée introuvable ou déjà traitée" })
  return { ok: true, ...result }
})