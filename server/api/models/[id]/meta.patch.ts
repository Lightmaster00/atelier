import { getDb } from "~~/shared/db"

/**
 * Manual edit of a model page: license, character, creator, type, tags.
 * Any hand-edited value is LOCKED in the .meta3d.json
 * and never overwritten by the robot.
 */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  const db = getDb()
  const model = db.prepare("SELECT id, path FROM models WHERE id = ?").get(id) as { id: number; path: string } | undefined
  if (!model) throw createError({ statusCode: 404, statusMessage: "model not found" })
  const patch = cleanPatch(await readBody<ModelPatch>(event))
  if (patch.empty) throw createError({ statusCode: 400, statusMessage: "nothing to update" })
  try {
    return { ok: true, locked: editModel(db, model, patch) }
  } catch (err) {
    throw createError({ statusCode: 500, statusMessage: `correction not saved: ${(err as Error).message}` })
  }
})
