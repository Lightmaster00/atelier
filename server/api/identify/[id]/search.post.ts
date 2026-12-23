import { availableSources, identify } from "../../../../robot/identify"
import { getDb } from "~~/shared/db"

/** New search, with the words typed by the user if any. Never files anything by itself. */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  const body = (await readBody<{ query?: string }>(event)) ?? {}
  if (!availableSources(getDb()).length) throw createError({ statusCode: 409, statusMessage: "no source available" })
  return identify(id, false, typeof body.query === "string" ? body.query.slice(0, 200) : undefined)
})
