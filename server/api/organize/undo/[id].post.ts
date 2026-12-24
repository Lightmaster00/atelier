import { undoOrganize } from "../../../../robot/organize"

/** Former folder and file names of a model. The organizer then leaves it alone. */
export default defineEventHandler((event) => {
  try {
    undoOrganize(Number(getRouterParam(event, "id")))
  } catch (err) {
    throw createError({ statusCode: 409, statusMessage: (err as Error).message })
  }
  return { ok: true }
})
