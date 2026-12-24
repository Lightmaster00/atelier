import { getDb } from "~~/shared/db"

/** Tries again a drop that failed, or adds one that is already in the library (`force`). */
export default defineEventHandler(async (event) => {
  const drop = dropOf(event, "failed", "duplicate")
  const body = (await readBody<{ force?: boolean }>(event).catch(() => null)) ?? {}
  const options = { ...JSON.parse(drop.options_json), force: body.force === true || undefined }
  getDb().prepare("UPDATE drops SET status = 'waiting', note = NULL, model_id = NULL, options_json = ? WHERE id = ?").run(JSON.stringify(options), drop.id)
  return { ok: true }
})
