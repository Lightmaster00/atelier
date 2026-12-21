import { getDb } from "~~/shared/db"
import { addToQueue, QueueError } from "~~/shared/print-queue"

/** Adds a model (optionally one variant) to the print queue. Any signed-in account may. */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ model_id?: unknown; variant_id?: unknown; note?: unknown }>(event).catch(() => null)
  try {
    const id = addToQueue(getDb(), {
      modelId: body?.model_id,
      variantId: body?.variant_id,
      note: body?.note,
      userId: event.context.user?.id ?? null,
    })
    return { ok: true, id }
  } catch (e) {
    if (e instanceof QueueError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
