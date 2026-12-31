import { getDb } from "~~/shared/db"
import { UNKNOWN_CREATOR } from "~~/shared/library"
import { applyIdentity } from "../../../robot/identify"

const MAX = 2000

/** Another name, category or collection: the folder follows, and the move can be undone from “To identify”. */
export default defineEventHandler(async (event) => {
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.filter((n): n is number => Number.isInteger(n)))] : []
  const text = (key: string) => (typeof body[key] === "string" ? (body[key] as string).trim().slice(0, 200) : "")
  const name = text("name"), category = text("category"), collection = text("collection")
  if (!ids.length || ids.length > MAX || (!name && !category && !collection) || (name && ids.length > 1)) throw createError({ statusCode: 400, statusMessage: "nothing to move" })
  if (category && !/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(category)) throw createError({ statusCode: 400, statusMessage: "category name" })

  const get = getDb().prepare("SELECT id, name, creator, license, collection, held FROM models WHERE id = ? AND missing_since IS NULL")
  let updated = 0
  const failed: Array<{ id: number; error: string }> = []
  for (const id of ids) {
    const m = get.get(id) as { id: number; name: string; creator: string | null; license: string | null; collection: string | null; held: number } | undefined
    try {
      if (!m) throw new Error("model not found")
      if (m.held) throw new Error("still to identify")
      await applyIdentity(id, { name: name || m.name, creator: m.creator && m.creator !== UNKNOWN_CREATOR ? m.creator : "", license: m.license ?? "", collection: collection || m.collection || "Uncategorized", category: category || undefined }, null, "user")
      updated++
    } catch (err) { failed.push({ id, error: (err as Error).message }) }
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
  return { ok: !failed.length, updated, failed }
})
