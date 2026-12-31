import { spareSupports } from "./supports"
import type Database from "better-sqlite3"
import { UNKNOWN_CREATOR } from "./library"

/**
 * “To clean up” page: finds what looks wrong and proposes a fix.
 * Nothing here touches the library: every fix goes through the bulk edit.
 */

export interface CleanupModel { id: number; name: string; license: string | null; creator: string | null; collection: string | null; path: string; total_size: number }
export interface DuplicateGroup { key: string; size: number; models: CleanupModel[] }
export interface Suggestion { value: string; models: CleanupModel[] }
export interface LicenseIssue { license: string; suggestion: string | null; reason: "alias" | "close" | "counter"; models: CleanupModel[] }

const COLUMNS = "id, name, license, creator, collection, path, total_size"

const normalize = (s: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()

export function ignored(db: Database.Database, kind: string): Set<string> {
  return new Set((db.prepare("SELECT key FROM cleanup_ignored WHERE kind = ?").all(kind) as Array<{ key: string }>).map((r) => r.key))
}

/** Models whose 3D files have exactly the same sizes. */
export function findDuplicates(db: Database.Database): DuplicateGroup[] {
  const skip = ignored(db, "duplicate")
  const rows = db.prepare(
    `SELECT ${COLUMNS}, signature FROM models WHERE missing_since IS NULL AND held = 0 AND signature IN (
       SELECT signature FROM models WHERE missing_since IS NULL AND held = 0 AND signature IS NOT NULL GROUP BY signature HAVING COUNT(*) > 1
     ) ORDER BY path`,
  ).all() as Array<CleanupModel & { signature: string }>
  const groups = new Map<string, DuplicateGroup>()
  for (const { signature, ...model } of rows) {
    if (skip.has(signature)) continue
    const group = groups.get(signature) ?? { key: signature, size: 0, models: [] }
    group.models.push(model)
    groups.set(signature, group)
  }
  // `size`: what keeping a single copy would free.
  for (const g of groups.values()) g.size = g.models.reduce((s, m) => s + m.total_size, 0) - Math.max(...g.models.map((m) => m.total_size))
  return [...groups.values()].sort((a, b) => b.size - a.size)
}

/** Unknown creators whose collection or name quotes a creator already in the library. */
export function suggestCreators(db: Database.Database): { suggestions: Suggestion[]; unknown: number } {
  const known = (db.prepare(
    "SELECT creator, COUNT(*) AS n FROM models WHERE missing_since IS NULL AND held = 0 AND creator NOT IN ('', ?) GROUP BY creator",
  ).all(UNKNOWN_CREATOR) as Array<{ creator: string; n: number }>)
    .map((c) => ({ creator: c.creator, key: normalize(c.creator) }))
    .filter((c) => c.key.length >= 4)
    .sort((a, b) => b.key.length - a.key.length) // the most precise name wins
  const unknown = db.prepare(`SELECT ${COLUMNS} FROM models WHERE missing_since IS NULL AND held = 0 AND (creator IS NULL OR creator IN ('', ?)) ORDER BY name`)
    .all(UNKNOWN_CREATOR) as CleanupModel[]
  const groups = new Map<string, CleanupModel[]>()
  for (const m of unknown) {
    const find = (text: string) => {
      const padded = ` ${normalize(text)} `
      return known.find((c) => padded.includes(` ${c.key} `))
    }
    // In a name, only a trailing “ - Creator” or “(Creator)” counts: “Wicked Witch” is not by Wicked.
    const tail = m.name.match(/(?:\s[-–|]\s*([^-–|()]+)|\(([^()]+)\))\s*$/)
    const hit = find(m.collection ?? "") ?? (tail ? known.find((c) => c.key === normalize(tail[1] ?? tail[2] ?? "")) : undefined)
    if (hit) groups.set(hit.creator, [...(groups.get(hit.creator) ?? []), m])
  }
  return {
    unknown: unknown.length,
    suggestions: [...groups].map(([value, models]) => ({ value, models })).sort((a, b) => b.models.length - a.models.length),
  }
}

/** Well-known names that are part of a franchise, not a franchise. */
const ALIASES: Record<string, string> = {
  kanto: "Pokémon", johto: "Pokémon", hoenn: "Pokémon", sinnoh: "Pokémon", unova: "Pokémon", kalos: "Pokémon",
  alola: "Pokémon", galar: "Pokémon", paldea: "Pokémon", aerodactyl: "Pokémon", pikachu: "Pokémon", charizard: "Pokémon",
  zelda: "The Legend of Zelda", mario: "Super Mario", jjk: "Jujutsu Kaisen", mha: "My Hero Academia",
  dbz: "Dragon Ball", "dragon ball z": "Dragon Ball", "dragon ball super": "Dragon Ball", "dragon ball gt": "Dragon Ball",
  lol: "League of Legends", aot: "Attack on Titan", dc: "DC Comics", warhammer: "Warhammer 40K",
}

/** `everything`: also the models set aside. */
export function findLicenseIssues(db: Database.Database, everything = false): LicenseIssue[] {
  const scope = everything ? "missing_since IS NULL" : "missing_since IS NULL AND held = 0"
  const skip = ignored(db, "license")
  const rows = db.prepare(
    `SELECT license, COUNT(*) AS n FROM models WHERE ${scope} AND license IS NOT NULL AND license != '' GROUP BY license`,
  ).all() as Array<{ license: string; n: number }>
  const byKey = rows.map((r) => ({ ...r, key: normalize(r.license) }))
  const issues: Array<Omit<LicenseIssue, "models">> = []

  for (const r of byKey) {
    if (skip.has(r.license)) continue
    const compact = r.key.replaceAll(" ", "")
    const existing = (name: string) => byKey.find((o) => o.key === normalize(name))?.license ?? name
    const roman = r.key.match(/^ff ?(\d{1,2}|[ivx]+)$/)
    const alias = roman ? "Final Fantasy" : (Object.hasOwn(ALIASES, r.key) ? ALIASES[r.key] : undefined)
    if (alias && normalize(alias) !== r.key) {
      issues.push({ license: r.license, suggestion: existing(alias), reason: "alias" })
      continue
    }
    if (!/\p{L}/u.test(r.license) && /[-_/]/.test(r.license)) {
      issues.push({ license: r.license, suggestion: null, reason: "counter" })
      continue
    }
    // Same letters (“Ranma 12” / “Ranma 1/2”) or “Name N” next to a bigger “Name”.
    const close = byKey.find((o) => o.license !== r.license && o.n >= r.n && (
      (o.key.replaceAll(" ", "") === compact && (o.n > r.n || o.license < r.license)) ||
      (o.key.length >= 4 && r.key.startsWith(`${o.key} `) && /^(\d+|[ivx]+|the .*)$/.test(r.key.slice(o.key.length + 1)))
    ))
    if (close) issues.push({ license: r.license, suggestion: close.license, reason: "close" })
  }
  const models = db.prepare(`SELECT ${COLUMNS} FROM models WHERE license = ? AND ${scope} ORDER BY name`)
  return issues
    .map((i) => ({ ...i, models: models.all(i.license) as CleanupModel[] }))
    .sort((a, b) => b.models.length - a.models.length || a.license.localeCompare(b.license))
}

export interface Spare { id: number; name: string; license: string | null; creator: string | null; path: string; files: number; bytes: number; left: number }
/** Models that hold the same parts twice: bare, and with supports. */
export function findSupports(db: Database.Database): Spare[] {
  const models = db.prepare(`SELECT id, name, license, creator, path, mesh_count FROM models WHERE missing_since IS NULL AND id IN
    (SELECT model_id FROM model_files WHERE is_image = 0 AND (rel_path LIKE '%sup%' OR rel_path LIKE '%ps%'))`).all() as Array<Omit<Spare, "files" | "bytes" | "left"> & { mesh_count: number }>
  const files = db.prepare("SELECT rel_path, size FROM model_files WHERE model_id = ? AND is_image = 0")
  const out: Spare[] = []
  for (const { mesh_count, ...m } of models) {
    const all = files.all(m.id) as Array<{ rel_path: string; size: number }>, spare = spareSupports(all)
    if (spare.length) out.push({ ...m, files: spare.length, bytes: spare.reduce((n, f) => n + f.size, 0), left: all.length - spare.length })
  }
  return out.sort((a, b) => b.bytes - a.bytes)
}
