import { getDb } from "~~/shared/db"
import { removeFromQueue } from "~~/shared/print-queue"

/** Takes an item out of the queue. */
export default defineEventHandler((event) => {
  const id = Number(getRouterParam(event, "id"))
  if (!Number.isInteger(id)) throw createError({ statusCode: 400 })
  if (!removeFromQueue(getDb(), id)) throw createError({ statusCode: 404, statusMessage: "élément introuvable" })
  return { ok: true }
})
