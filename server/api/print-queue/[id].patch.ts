import { getDb } from "~~/shared/db"
import { updateQueueItem, QueueError } from "~~/shared/print-queue"

/** Changes the status (a_imprimer | en_cours | fait) or the note of a queue item. */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  if (!Number.isInteger(id)) throw createError({ statusCode: 400 })
  const body = await readBody<{ status?: unknown; note?: unknown }>(event).catch(() => null)
  try {
    updateQueueItem(getDb(), id, { status: body?.status, note: body?.note })
    return { ok: true }
  } catch (e) {
    if (e instanceof QueueError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
