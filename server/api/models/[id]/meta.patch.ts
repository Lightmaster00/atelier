import { getDb } from "~~/shared/db"
import { writeMetaLocked } from "../../../../robot/meta"

/**
 * Manual edit of a model page: license, character, creator, type.
 * Any hand-edited value is LOCKED in the .meta3d.json
 * and never overwritten by the robot.
 */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  const db = getDb()
  const model = db.prepare("SELECT path FROM models WHERE id = ?").get(id) as { path: string } | undefined
  if (!model) throw createError({ statusCode: 404, statusMessage: "model not found" })

  const body = await readBody<{ license?: string; character?: string; creator?: string; type?: string }>(event)
  const patch: Record<string, string> = {}
  for (const key of ["license", "character", "creator", "type"] as const) {
    if (typeof body[key] === "string" && body[key]!.trim()) patch[key] = body[key]!.trim()
  }
  if (Object.keys(patch).length === 0) throw createError({ statusCode: 400, statusMessage: "nothing to update" })

  writeMetaLocked(model.path, patch)

  const colName = (k: string) => (k === "character" ? "character_name" : k)
  const sets = Object.keys(patch).map((k) => `${colName(k)} = ?`)
  db.prepare(`UPDATE models SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`).run(
    ...Object.values(patch),
    id,
  )

  // Rafraîchit la recherche plein texte.
  const row = db.prepare("SELECT name, license, character_name FROM models WHERE id = ?").get(id) as {
    name: string; license: string | null; character_name: string | null
  }
  db.prepare("DELETE FROM models_fts WHERE model_id = ?").run(id)
  db.prepare("INSERT INTO models_fts (model_id, title, license, character_name) VALUES (?, ?, ?, ?)")
    .run(id, row.name, row.license ?? "", row.character_name ?? "")

  return { ok: true, locked: Object.keys(patch) }
})