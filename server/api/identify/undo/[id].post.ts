import { undoMove } from "../../../../robot/identify"

/** Puts a filed model back where it was, with its former names. */
export default defineEventHandler((event) => {
  try {
    if (!undoMove(Number(getRouterParam(event, "id")))) throw new Error("already undone")
  } catch (err) {
    throw createError({ statusCode: 409, statusMessage: (err as Error).message })
  }
  return { ok: true }
})
