import { validateTidy } from "../../../../../robot/arrivee"

/** Validates a proposed tidy-up (verified move, never overwrites). */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  if (!Number.isFinite(id)) throw createError({ statusCode: 400 })
  const overrides = await readBody<Record<string, string>>(event).catch(() => ({}))
  const result = validateTidy(id, overrides)
  if (!result) throw createError({ statusCode: 404, statusMessage: "entry not found or already processed" })
  return { ok: true, ...result }
})