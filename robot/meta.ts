import { readFileSync, writeFileSync, existsSync } from "node:fs"
import path from "node:path"

/**
 * `.meta3d.json` caché dans chaque dossier de modèle = source de vérité.
 * La base SQLite n'est qu'un index reconstructible.
 * Toute valeur dont la clé est dans `locks` est verrouillée : le robot
 * ne l'écrase jamais (correction manuelle).
 */

export interface Meta3d {
  version: 1
  license?: string
  character?: string
  creator?: string
  type?: string
  /** Suggestion IA non validée (file « À vérifier ») — jamais traitée comme une licence. */
  license_suggestion?: string
  /** Clés verrouillées par correction manuelle. */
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
    console.warn(`[meta] ${p} illisible, ignoré`)
  }
  return null
}

/**
 * Écrit un patch en verrouillant chaque champ fourni : la valeur devient
 * la source de vérité et le robot ne l'écrasera plus jamais.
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

/** Fusionne un patch sans jamais toucher aux champs verrouillés. */
export function writeMeta(modelDir: string, patch: Partial<Meta3d>): Meta3d {
  const current = readMeta(modelDir) ?? { version: 1 as const, locks: {} }
  const merged: Meta3d = { ...current, locks: { ...(current.locks ?? {}) } }

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === null || value === "") continue
    if (merged.locks[key]) continue // verrouillé : jamais écrasé
    ;(merged as Record<string, unknown>)[key] = value
  }

  writeFileSync(metaPath(modelDir), JSON.stringify(merged, null, 2) + "\n", "utf8")
  return merged
}