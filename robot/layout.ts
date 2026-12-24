import type Database from "better-sqlite3"
import { getDb } from "../shared/db"
import { config } from "./config"

/**
 * Folder layout of the library: what each folder level means.
 * `ATELIER_LAYOUT` (e.g. "category/license/creator/collection/model") wins;
 * otherwise it is derived from ATELIER_MODEL_DEPTH (4 or 5 levels).
 */
/** Folder used when filing a model whose license is not known. */
export const UNKNOWN_LICENSE = "Unknown License"

export type LayoutField = "category" | "license" | "creator" | "collection" | "model"

const FIELDS: LayoutField[] = ["category", "license", "creator", "collection", "model"]
const CLASSIC: LayoutField[] = ["category", "creator", "collection", "model"]

export function parseLayout(text: string): LayoutField[] | null {
  const parts = text.split("/").map((s) => s.trim().toLowerCase()).filter(Boolean) as LayoutField[]
  if (parts.length === 0 || parts.at(-1) !== "model") return null
  if (parts.some((p) => !FIELDS.includes(p)) || new Set(parts).size !== parts.length) return null
  return parts
}

export function configuredLayout(): LayoutField[] {
  if (config.layout) {
    const parsed = parseLayout(config.layout)
    if (parsed) return parsed
    console.warn(`[robot] ATELIER_LAYOUT invalid (${config.layout}) — using the default layout`)
  }
  return config.modelDepth === 5 ? FIELDS : CLASSIC
}

/** Layout of one model path: the configured one when it fits, else guessed from its depth. */
export function layoutFor(depth: number, layout: LayoutField[]): LayoutField[] | null {
  if (depth === layout.length) return layout
  if (depth === 5) return FIELDS
  if (depth === 4) return CLASSIC
  return null
}

export type FolderFields = Record<LayoutField, string>

/** Reads the folder names of a model path. Unknown depths keep first = category, last = model. */
export function fieldsFromPath(segments: string[], layout: LayoutField[]): FolderFields {
  const out: FolderFields = { category: segments[0] ?? "", license: "", creator: "", collection: "", model: segments.at(-1) ?? "" }
  const used = layoutFor(segments.length, layout)
  if (used) used.forEach((field, i) => { out[field] = segments[i]! })
  return out
}

/** Same folder levels as the rest of the library (the depth seen by the last scan). */
export function usedLayout(db: Database.Database): LayoutField[] {
  const seen = db.prepare("SELECT value FROM scan_state WHERE key = 'model_depth'").get() as { value: string } | undefined
  const configured = configuredLayout()
  return (!config.layout && seen && layoutFor(Number(seen.value), configured)) || configured
}

/** Folder names of a model to file. A name is one folder: it can never climb out of the library. */
export function targetSegments(filing: { category: string; license?: string; creator: string; collection: string; name: string }): string[] {
  const values = { ...filing, license: filing.license || UNKNOWN_LICENSE, model: filing.name }
  return usedLayout(getDb()).map((field) => values[field].replace(/[/\\\0]/g, "-").replace(/^\.+$/, "-").trim() || "-")
}
