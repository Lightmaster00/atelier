import type Database from "better-sqlite3"
import { getTags, indexModel, setTags } from "../../shared/library"
import { writeMetaLocked } from "../../robot/meta"
import { isUp } from "../../shared/assembly"
import { cleanTags } from "../../robot/sheet"

export interface ModelPatch {
  license?: unknown
  character?: unknown
  creator?: unknown
  type?: unknown
  tags?: unknown
  up?: unknown
  addTags?: unknown
  removeTags?: unknown
}

const COLUMN = { license: "license", character: "character_name", creator: "creator", type: "type" } as const

/** Text fields of a patch, trimmed. Empty fields are ignored: they mean “leave as is”. */
export function cleanPatch(body: ModelPatch | null | undefined) {
  const text: Record<string, string> = {}
  for (const key of Object.keys(COLUMN) as Array<keyof typeof COLUMN>) {
    const v = body?.[key]
    if (typeof v === "string" && v.trim()) text[key] = v.trim().slice(0, 200)
  }
  const tags = Array.isArray(body?.tags) ? cleanTags(body.tags) : null
  const add = cleanTags(body?.addTags)
  const remove = cleanTags(body?.removeTags).map((t) => t.toLowerCase())
  const up = isUp(body?.up) ? body.up : null
  const empty = !up && Object.keys(text).length === 0 && !tags && add.length === 0 && remove.length === 0
  return { text, tags, up, add, remove, empty }
}

/**
 * Applies a manual correction: locked in the `.meta3d.json` first (the source
 * of truth), then in the database. Throws if the file cannot be written.
 */
export function editModel(db: Database.Database, model: { id: number; path: string }, patch: ReturnType<typeof cleanPatch>): string[] {
  const meta: Record<string, string | string[]> = { ...patch.text }
  let tags = patch.tags
  if (patch.add.length || patch.remove.length) {
    tags = cleanTags([...(tags ?? getTags(db, model.id)), ...patch.add]).filter((t) => !patch.remove.includes(t.toLowerCase()))
  }
  if (tags) meta.tags = tags
  if (patch.up) meta.up = patch.up
  writeMetaLocked(model.path, meta)

  db.transaction(() => {
    const keys = Object.keys(patch.text) as Array<keyof typeof COLUMN>
    if (keys.length) {
      const verified = patch.text.license ? ", verify_state = 'ok', verify_suggestion = NULL" : ""
      db.prepare(`UPDATE models SET ${keys.map((k) => `${COLUMN[k]} = ?`).join(", ")}${verified}, updated_at = datetime('now') WHERE id = ?`)
        .run(...keys.map((k) => patch.text[k]), model.id)
    }
    // The picture is drawn again by the robot.
    if (patch.up) db.prepare("UPDATE models SET up_manual = ?, render = NULL WHERE id = ?").run(patch.up, model.id)
    if (tags) setTags(db, model.id, tags)
    indexModel(db, model.id)
  })()
  return Object.keys(meta)
}
