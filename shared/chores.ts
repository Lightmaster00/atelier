import { existsSync, readdirSync, statfsSync } from "node:fs"
import path from "node:path"
import type Database from "better-sqlite3"

/** Long work asked from a page and done by the robot, one after the other. */
export type ChoreKind = "open" | "supports" | "empty" | "measure"
export interface Chore { id: number; kind: ChoreKind; payload_json: string; status: "waiting" | "working" | "done" | "failed"; note: string | null }

export function ensureChores(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS chores (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'waiting', note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT
  )`)
}
/** The same request twice is one request. */
export function askFor(db: Database.Database, kind: ChoreKind, payload: object = {}): number {
  const json = JSON.stringify(payload)
  const same = db.prepare("SELECT id FROM chores WHERE kind = ? AND payload_json = ? AND status = 'waiting'").get(kind, json) as { id: number } | undefined
  return same?.id ?? Number(db.prepare("INSERT INTO chores (kind, payload_json) VALUES (?, ?)").run(kind, json).lastInsertRowid)
}

const put = (db: Database.Database, key: string, value: string) => { db.prepare("INSERT INTO scan_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value) }
const read = <T>(db: Database.Database, key: string): T | null => {
  const row = db.prepare("SELECT value FROM scan_state WHERE key = ?").get(key) as { value: string } | undefined
  try { return row ? JSON.parse(row.value) : null } catch { return null }
}

/** What the robot is busy with, for the menu. */
export interface Activity { what: "scan" | "corrections" | "photos" | ChoreKind; done?: number; total?: number; at: number }
let told = 0
export function say(db: Database.Database, a: Omit<Activity, "at">, now = false) {
  if (!now && Date.now() - told < 1500) return
  told = Date.now()
  put(db, "activity", JSON.stringify({ ...a, at: told }))
}
export const quiet = (db: Database.Database) => { told = 0; db.prepare("DELETE FROM scan_state WHERE key = 'activity'").run() }
/** One big model can take minutes; after half an hour without news the robot was stopped. */
export function activity(db: Database.Database): Activity | null {
  const a = read<Activity>(db, "activity")
  return a && Date.now() - a.at < 30 * 60_000 ? a : null
}

/** Folders beside the library where Atelier puts what is no longer wanted. */
export const ASIDE = ["_presupported", "_presupportes", "_doublons", "_restes"]
export const besideLibrary = () => path.dirname(path.resolve(process.env.ATELIER_LIBRARY_PATH ?? "."))
export const asideFolders = () => ASIDE.filter((n) => existsSync(path.join(besideLibrary(), n)) && readdirSync(path.join(besideLibrary(), n)).length > 0)
export interface Measure { at: number; folders: Record<string, { files: number; bytes: number }> }
export const measured = (db: Database.Database) => read<Measure>(db, "storage")
export const saveMeasure = (db: Database.Database, folders: Measure["folders"]) => put(db, "storage", JSON.stringify({ at: Date.now(), folders }))
export function disk(): { free: number; total: number } | null {
  try { const s = statfsSync(besideLibrary()); return { free: s.bavail * s.bsize, total: s.blocks * s.bsize } } catch { return null }
}
