import { getDb } from "~~/shared/db"

/** “This is fine”: the group or the license is not reported again. */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ kind?: unknown; key?: unknown }>(event)
  if ((body?.kind !== "duplicate" && body?.kind !== "license") || typeof body.key !== "string" || !body.key) {
    throw createError({ statusCode: 400, statusMessage: "kind and key required" })
  }
  getDb().prepare("INSERT OR IGNORE INTO cleanup_ignored (kind, key) VALUES (?, ?)").run(body.kind, body.key)
  return { ok: true }
})
