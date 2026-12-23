import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

/**
 * `model.json`: a sheet written by another tool in the model folder.
 * Read-only for Atelier — corrections go to `.meta3d.json`.
 */
export const SHEET_FILE = "model.json"

export interface Sheet {
  name?: string
  category?: string
  license?: string
  creator?: string
  collection?: string
  character?: string
  type?: string
  completeness?: string
  nsfw?: boolean
  tags?: string[]
  description?: string
  sourceUrl?: string
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined)
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter((s): s is string => !!s) : [])

export function cleanTags(tags: unknown): string[] {
  const seen = new Map<string, string>()
  for (const tag of list(tags)) if (!seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag.slice(0, 60))
  return [...seen.values()].slice(0, 50)
}

/** Only http(s) links are kept: they end up in a clickable link. */
export function cleanUrl(v: unknown): string | undefined {
  const s = str(v)
  return s && /^https?:\/\//i.test(s) ? s : undefined
}

export function parseSheet(text: string): Sheet | null {
  let j: Record<string, unknown>
  try {
    j = JSON.parse(text)
  } catch {
    return null
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return null
  const status = str(j.statut)
  return {
    name: str(j.nom) ?? str(j.name),
    category: str(j.categorie) ?? str(j.category),
    license: str(j.licence) ?? str(j.license),
    creator: str(j.createur) ?? str(j.creator),
    collection: str(j.collection),
    character: list(j.personnages ?? j.characters).join(", ") || undefined,
    type: str(j.type),
    completeness: status === "complet" ? "complet" : status === "incomplet" ? "probablement incomplet" : undefined,
    nsfw: j.nsfw === true,
    tags: cleanTags([...list(j.tags), ...list(j.tags_en)]),
    description: str(j.description),
    sourceUrl: cleanUrl(j.source_url),
  }
}

export function readSheet(modelDir: string): Sheet | null {
  const p = path.join(modelDir, SHEET_FILE)
  if (!existsSync(p)) return null
  try {
    const sheet = parseSheet(readFileSync(p, "utf8"))
    if (!sheet) console.warn(`[robot] ${p} unreadable, skipped`)
    return sheet
  } catch (err) {
    console.warn(`[robot] ${p}: ${(err as Error).message}`)
    return null
  }
}
