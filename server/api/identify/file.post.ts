import { getDb } from "~~/shared/db"
import { cleanName } from "~~/shared/names"
import { applyIdentity, forgetKnowledge } from "../../../robot/identify"

/** Files several models at once. Empty fields keep what is known; a creator nobody knows does not hold anything back. */
export default defineEventHandler(async (event) => {
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Number.isInteger).slice(0, 1000)
  const text = (key: string) => (typeof body[key] === "string" ? (body[key] as string).trim().slice(0, 200) : "")
  if (!ids.length) throw createError({ statusCode: 400, statusMessage: "ids required" })
  const db = getDb()
  const failed: Array<{ id: number; error: string }> = []
  let filed = 0
  for (const id of ids) {
    const m = db.prepare("SELECT name, license, creator, collection FROM models WHERE id = ? AND missing_since IS NULL").get(id) as { name: string; license: string | null; creator: string | null; collection: string | null } | undefined
    if (!m) { failed.push({ id, error: "not found" }); continue }
    const license = text("license") || m.license || "Original", creator = text("creator") || (m.creator ?? "")
    try {
      await applyIdentity(id, { name: cleanName(m.name, { license, creator, collection: m.collection }), creator, license, collection: "Uncategorized" }, null, "user")
      filed++
    } catch (err) { failed.push({ id, error: (err as Error).message }) }
  }
  forgetKnowledge()
  return { filed, failed }
})
