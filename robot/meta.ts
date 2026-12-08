import { readFileSync, writeFileSync, existsSync } from "node:fs"
import path from "node:path"

/**
 * The hidden `.meta3d.json` in each model folder = source of truth.
 * La base SQLite n'est qu'un index reconstructible.
 * Any value whose key is in `locks` is locked: the robot
 * never overwrites it (manual correction).
 */

export interface Meta3d {
  version: 1
  license?: string
  character?: string
  creator?: string
  type?: string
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

/**
 * Writes a patch while locking every provided field: the value becomes
 * the source of truth and the robot will never overwrite it again.
 */
export function writeMetaLocked(modelDir: string, patch: Record<string, string>): Meta3d {
  const current = readMeta(modelDir) ?? { version: 1 as const, locks: {} }
  const merged: Meta3d = { ...current, locks: { ...(current.locks ?? {}) } }
  for (const [key, value] of Object.entries(patch)) {
    if (!value) continue
    ;(merged as Record<string, unknown>)[key] = value
    merged.locks[key] = true
  }
  writeFileSync(metaPath(modelDir), JSON.stringify(merged, null, 2) + "\n", "utf8")
  return merged
}

/** Merges a patch without ever touching locked fields. */
export function writeMeta(modelDir: string, patch: Partial<Meta3d>): Meta3d {
  const current = readMeta(modelDir) ?? { version: 1 as const, locks: {} }
  const merged: Meta3d = { ...current, locks: { ...(current.locks ?? {}) } }

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === null || value === "") continue
    if (merged.locks[key]) continue // locked: never overwritten
    ;(merged as Record<string, unknown>)[key] = value
  }

  writeFileSync(metaPath(modelDir), JSON.stringify(merged, null, 2) + "\n", "utf8")
  return merged
}