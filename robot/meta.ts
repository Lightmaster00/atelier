import { readFileSync, writeFileSync, existsSync, renameSync } from "node:fs"
import path from "node:path"

/**
 * The hidden `.meta3d.json` in each model folder = source of truth.
 * La base SQLite n'est qu'un index reconstructible.
 * Any value whose key is in `locks` is locked: the robot
 * never overwrites it (manual correction).
 */

/** What the identification robot found, or what was confirmed on its page. */
export interface WebInfo {
  name?: string
  creator?: string
  license?: string
  collection?: string
  description?: string
  source_url?: string
  site?: string
  tags?: string[]
  original_name?: string
  by: "robot" | "user"
  at: string
}

export interface Meta3d {
  version: 1
  license?: string
  character?: string
  creator?: string
  type?: string
  tags?: string[]
  /** Axis pointing up, chosen by hand: z, y, -y, -z, x or -x. */
  up?: string
  /** Found on the internet: wins over the folder and model.json, never over a locked value. */
  web?: WebInfo
  /** Unvalidated AI suggestion (“To verify” queue) — never treated as a license. */
  license_suggestion?: string
  /** Keys locked by manual correction. */
  locks: Record<string, boolean>
}

const META_FILE = ".meta3d.json"

export function metaPath(modelDir: string): string {
  return path.join(modelDir, META_FILE)
}

export function readMeta(modelDir: string): Meta3d | null {
  const p = metaPath(modelDir)
  if (!existsSync(p)) return null
  try {
    const parsed = JSON.parse(readFileSync(p, "utf8"))
    if (parsed && typeof parsed === "object" && parsed.version === 1) {
      return { locks: {}, ...parsed } as Meta3d
    }
  } catch {
    console.warn(`[meta] ${p} unreadable, skipped`)
  }
  return null
}

/** Atomic write: a crash never leaves a half-written source of truth. */
export function saveMeta(modelDir: string, meta: Meta3d) {
  const p = metaPath(modelDir)
  const tmp = `${p}.tmp`
  writeFileSync(tmp, JSON.stringify(meta, null, 2) + "\n", "utf8")
  renameSync(tmp, p)
}

/**
 * Writes a patch while locking every provided field: the value becomes
 * the source of truth and the robot will never overwrite it again.
 */
export function writeMetaLocked(modelDir: string, patch: Record<string, string | string[]>): Meta3d {
  const current = readMeta(modelDir) ?? { version: 1 as const, locks: {} }
  const merged: Meta3d = { ...current, locks: { ...(current.locks ?? {}) } }
  for (const [key, value] of Object.entries(patch)) {
    if (!value) continue // an empty tag list is a valid correction
    ;(merged as unknown as Record<string, unknown>)[key] = value
    merged.locks[key] = true
  }
  saveMeta(modelDir, merged)
  return merged
}

/**
 * Merges a patch without ever touching locked fields. The file is only written
 * when something changed. A read-only library is still indexed.
 */
export function writeMeta(modelDir: string, patch: Partial<Meta3d>): Meta3d {
  const existing = readMeta(modelDir)
  const current = existing ?? { version: 1 as const, locks: {} }
  const merged: Meta3d = { ...current, locks: { ...(current.locks ?? {}) } }

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === null || value === "") continue
    if (merged.locks[key]) continue // locked: never overwritten
    ;(merged as unknown as Record<string, unknown>)[key] = value
  }

  if (!existing || JSON.stringify(existing) !== JSON.stringify(merged)) {
    try {
      saveMeta(modelDir, merged)
    } catch (err) {
      console.warn(`[meta] ${metaPath(modelDir)} not written: ${(err as Error).message}`)
    }
  }
  return merged
}
