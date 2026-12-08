import { dismissTidy } from "../../../../../robot/arrivee"

/** Ignores a tidying proposal (the file stays in the arrival folder). */
export default defineEventHandler((event) => {
  const id = Number(getRouterParam(event, "id"))
  if (!Number.isFinite(id)) throw createError({ statusCode: 400 })
  dismissTidy(id)
  return { ok: true }
})