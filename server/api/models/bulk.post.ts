import { getDb } from "~~/shared/db"

const MAX = 10_000

/** Same correction on many models. Reports the ones that could not be saved. */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ ids?: unknown; patch?: ModelPatch }>(event)
  const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.filter((n): n is number => Number.isInteger(n)))] : []
  if (ids.length === 0 || ids.length > MAX) throw createError({ statusCode: 400, statusMessage: `between 1 and ${MAX} models` })
  const patch = cleanPatch(body.patch)
  if (patch.empty) throw createError({ statusCode: 400, statusMessage: "nothing to update" })

  const db = getDb()
  const get = db.prepare("SELECT id, path, name FROM models WHERE id = ? AND missing_since IS NULL")
  let updated = 0
  const failed: Array<{ id: number; name: string | null; error: string }> = []
  for (const [i, id] of ids.entries()) {
    const model = get.get(id) as { id: number; path: string; name: string } | undefined
    if (!model) { failed.push({ id, name: null, error: "model not found" }); continue }
    try {
      editModel(db, model, patch)
      updated++
    } catch (err) {
      failed.push({ id, name: model.name, error: (err as Error).message })
    }
    if (i % 50 === 49) await new Promise<void>((resolve) => setImmediate(resolve))
  }
  return { ok: failed.length === 0, updated, failed }
})
