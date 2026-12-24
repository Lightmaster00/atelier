import path from "node:path"
import type { H3Event } from "h3"
import { getDb } from "~~/shared/db"

export interface DropRow { id: number; name: string; status: string; source_path: string | null; options_json: string; model_id: number | null; note: string | null; created_at: string; finished_at: string | null }

/** The drop of the address, in one of the given states. */
export function dropOf(event: H3Event, ...status: string[]): DropRow {
  const row = getDb().prepare("SELECT * FROM drops WHERE id = ?").get(Number(getRouterParam(event, "id"))) as DropRow | undefined
  if (!row) throw createError({ statusCode: 404, statusMessage: "drop not found" })
  if (status.length && !status.includes(row.status)) throw createError({ statusCode: 409, statusMessage: `drop is ${row.status}` })
  return row
}

/** “folder/file.stl” sent by the browser → safe path inside the drop, or null. */
export function dropPath(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 1000) return null
  const parts = raw.split(/[/\\]+/).filter(Boolean)
  if (!parts.length || parts.length > 12 || parts.some((p) => p === "." || p === "..")) return null
  // Hidden files are system leftovers; the rest only loses what a disk refuses.
  if (parts.some((p) => p.startsWith("."))) return null
  return path.join(...parts.map((p) => p.normalize("NFC").replace(/[\0-\x1f:*?"<>|]/g, "_").slice(0, 200)))
}

export const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : undefined)
