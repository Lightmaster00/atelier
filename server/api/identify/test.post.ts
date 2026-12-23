import { getDb } from "~~/shared/db"
import { ask, clearErrors } from "../../../robot/identify"
import { isReady, SOURCES } from "../../../robot/sources"

/** One real search, to check a key. */
export default defineEventHandler(async (event) => {
  const { source: id } = (await readBody<{ source?: string }>(event)) ?? {}
  const source = SOURCES.find((s) => s.id === id)
  if (!source || !isReady(getDb(), source)) throw createError({ statusCode: 400, statusMessage: "source not configured" })
  clearErrors(getDb())
  try {
    const found = await ask(source, "dragon")
    return { ok: true, found: found.length, example: found[0]?.title ?? null }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
})
