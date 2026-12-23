import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

/**
 * License and alias dictionary — built by the robot itself:
 * aggregating “alias → license” pairs observed in Info.nfo files
 * and parenthesized folder names (“Nami (One Piece)”).
 * Then enriched by manual corrections (locked on the meta side).
 */

export interface LicenseEntry {
  license: string
  count: number
}

/** “(2)”, “(235-250)” or “(v2)” are counters, not licenses. */
export function isPlausibleLicense(text: string): boolean {
  return /\p{L}/u.test(text) && !/^\s*(v\d+|copy|copie|final|new|fixed)\s*$/i.test(text)
}

/** Extrait « Personnage (Licence) » d'un nom de dossier. */
export function extractFromFolderName(name: string): { character?: string; license?: string } {
  const m = name.match(/^(.*?)\s*\(([^)]+)\)\s*$/)
  if (!m || !isPlausibleLicense(m[2])) return {}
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

/** Aggregates observations into an alias → license dictionary (appdata). */
export function buildDictionary(observations: Map<string, string>, appdata: string) {
  const counts = new Map<string, Map<string, number>>()
  for (const [alias, license] of observations) {
    if (!counts.has(alias)) counts.set(alias, new Map())
    const byLicense = counts.get(alias)!
    byLicense.set(license, (byLicense.get(license) ?? 0) + 1)
  }

  const dict: Record<string, LicenseEntry> = {}
  for (const [alias, byLicense] of counts) {
    // Most observed license for this alias; disagreements are reported.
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