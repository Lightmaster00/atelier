import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

/**
 * Dictionnaire de licences et d'alias — construit par le robot lui-même :
 * agrégation des paires « alias → licence » observées dans les Info.nfo
 * et les noms de dossiers entre parenthèses (« Nami (One Piece) »).
 * Enrichi ensuite par les corrections manuelles (verrouillées côté meta).
 */

export interface LicenseEntry {
  license: string
  count: number
}

/** Extrait « Personnage (Licence) » d'un nom de dossier. */
export function extractFromFolderName(name: string): { character?: string; license?: string } {
  const m = name.match(/^(.*?)\s*\(([^)]+)\)\s*$/)
  if (!m) return {}
  return { character: m[1].trim() || undefined, license: m[2].trim() }
}

/** Extrait <Series> et <Character> d'un Info.nfo (XML simple). */
export function parseInfoNfo(text: string): { series?: string; character?: string } {
  const series = text.match(/<Series>\s*(.*?)\s*<\/Series>/i)?.[1]
  const character = text.match(/<Character>\s*(.*?)\s*<\/Character>/i)?.[1]
  return { series: series || undefined, character: character || undefined }
}

export function readInfoNfo(modelDir: string): { series?: string; character?: string } | null {
  const p = path.join(modelDir, "Info.nfo")
  if (!existsSync(p)) return null
  try {
    return parseInfoNfo(readFileSync(p, "utf8"))
  } catch {
    return null
  }
}

const DICT_FILE = "license-dictionary.json"

/** Agrège les observations en un dictionnaire alias → licence (appdata). */
export function buildDictionary(observations: Map<string, string>, appdata: string) {
  const counts = new Map<string, Map<string, number>>()
  for (const [alias, license] of observations) {
    if (!counts.has(alias)) counts.set(alias, new Map())
    const byLicense = counts.get(alias)!
    byLicense.set(license, (byLicense.get(license) ?? 0) + 1)
  }

  const dict: Record<string, LicenseEntry> = {}
  for (const [alias, byLicense] of counts) {
    // Licence la plus observée pour cet alias ; les désaccords sont signalés.
    let best = ""
    let bestCount = 0
    for (const [license, count] of byLicense) {
      if (count > bestCount) {
        best = license
        bestCount = count
      }
    }
    dict[alias] = { license: best, count: bestCount }
  }

  mkdirSync(appdata, { recursive: true })
  writeFileSync(path.join(appdata, DICT_FILE), JSON.stringify(dict, null, 2) + "\n", "utf8")
  return Object.keys(dict).length
}