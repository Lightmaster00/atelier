import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import type Database from "better-sqlite3"
import { getDb, getMode } from "../shared/db"
import { renamePlan } from "../shared/file-names"
import { folderName } from "../shared/identify"
import { indexModel, knownCreator, refreshCover } from "../shared/library"
import { cleanName, collectionLabel } from "../shared/names"
import { config } from "./config"
import { MESH_EXTS } from "./completeness"
import { existingName, moveFolder, pruneEmpty } from "./identify"
import { IMAGE_EXTS, PICTURES } from "./inventory"
import { fieldsFromPath, UNKNOWN_LICENSE, usedLayout } from "./layout"
import { readMeta, saveMeta } from "./meta"
import { SHEET_FILE } from "./sheet"
import { undoFalseCreators } from "./corrections"

/**
 * Organizer: gives every model of the library a readable folder, at the place
 * its license, creator and collection call for, and clean file names. Nothing
 * is ever overwritten; every change is written down first, so that it can be
 * finished or cancelled after a power cut, and undone from the interface.
 */
interface Row { id: number; path: string; name: string; category: string; license: string | null; creator: string | null; collection: string | null; held: number; names_kept: number }
type Pair = [from: string, to: string]
export interface Plan { from: string; to: string; files: Pair[] }

const COLUMNS = "id, path, name, category, license, creator, collection, held, names_kept"
const SORTING = /^(uncategorized|unknown.*|inconnu|divers|misc)$/i

/** Folder a model should have, from what is known about it. */
function idealFolder(db: Database.Database, m: Row, root: string): string {
  const segments = path.relative(root, m.path).split(path.sep)
  const layout = usedLayout(db)
  const now = fieldsFromPath(segments, layout)
  const creator = knownCreator(m.creator)
  const sorted = m.collection ?? ""
  // Only a name that says nothing more than its creator or its license goes away.
  const collection = collectionLabel(sorted, { license: m.license, creator }) ? sorted : SORTING.test(now.collection) ? now.collection : "Uncategorized"
  const values = {
    category: now.category || m.category || "figures",
    license: m.license || now.license || UNKNOWN_LICENSE,
    creator: creator ?? (/^(unknown.*|inconnu)$/i.test(now.creator) ? now.creator : "Unknown Creator"),
    collection,
    model: m.name,
  }
  const names = layout.map((field) => folderName(values[field]))
  let dir = root
  for (const s of names.slice(0, -1)) dir = path.join(dir, existingName(dir, s) ?? s)

  const last = names.at(-1)!
  const free = (name: string) => {
    const target = path.join(dir, name)
    if (target === m.path) return true
    const there = existingName(dir, name)
    if (there && path.join(dir, there) !== m.path) return false
    return !db.prepare("SELECT 1 FROM models WHERE path = ? AND missing_since IS NULL").get(target)
  }
  if (free(last)) return path.join(dir, last)
  // Two versions of one figure: the word that tells them apart comes back.
  const version = path.basename(m.path).match(/\bN?SFW\b(?!.*\bN?SFW\b)/i)?.[0].toUpperCase()
  if (version && free(`${last} ${version}`)) return path.join(dir, `${last} ${version}`)
  for (let n = 2; ; n++) if (free(`${last} (${n})`)) return path.join(dir, `${last} (${n})`)
}

const renamed = (ext: string) => MESH_EXTS.has(ext) || IMAGE_EXTS.has(ext)

/** What would change for one model, or null. `filesOnly`: the folder stays where it is. */
export function planModel(id: number, filesOnly = false): Plan | null {
  const db = getDb()
  const m = db.prepare(`SELECT ${COLUMNS} FROM models WHERE id = ? AND missing_since IS NULL`).get(id) as Row | undefined
  const root = path.resolve(config.libraryPath)
  if (!m || m.held || m.names_kept || !m.path.startsWith(root + path.sep)) return null
  const files = (db.prepare("SELECT rel_path FROM model_files WHERE model_id = ?").all(id) as Array<{ rel_path: string }>).map((f) => f.rel_path)
  const plan: Plan = {
    from: m.path,
    to: filesOnly ? m.path : idealFolder(db, m, root),
    files: renamePlan(files, renamed, knownCreator(m.creator)),
  }
  return plan.to === plan.from && plan.files.length === 0 ? null : plan
}

/** model.json lists the parts by file name: it follows. */
function renameInSheet(text: string, files: Pair[]): string {
  let sheet: any
  try { sheet = JSON.parse(text) } catch { return text }
  const list = Array.isArray(sheet?.pieces) ? sheet.pieces : Array.isArray(sheet?.parts) ? sheet.parts : null
  if (!list) return text
  const whole = new Map(files), base = new Map<string, string | null>()
  for (const [a, b] of files) base.set(path.posix.basename(a), base.has(path.posix.basename(a)) ? null : path.posix.basename(b))
  let changed = false
  for (const piece of list) for (const key of ["fichier", "file", "path"]) {
    if (typeof piece?.[key] !== "string") continue
    const to = whole.get(piece[key].replaceAll("\\", "/")) ?? (piece[key].includes("/") ? null : base.get(piece[key]))
    if (to) { piece[key] = to; changed = true }
  }
  return changed ? `${JSON.stringify(sheet, null, 2)}\n` : text
}

function write(file: string, text: string) {
  writeFileSync(`${file}.tmp`, text)
  renameSync(`${file}.tmp`, file)
}

/** The same renames undone: last first, a name may have been freed for another file. */
const backwards = (files: Pair[]) => [...files].reverse().map(([a, b]): Pair => [b, a])

/** Renames inside a folder; puts everything back when one of them fails. */
function renameFiles(dir: string, files: Pair[]) {
  const done: Pair[] = []
  try {
    for (const [from, to] of files) {
      const a = path.join(dir, from), b = path.join(dir, to)
      if (existsSync(b) && a.toLowerCase() !== b.toLowerCase()) throw new Error(`already there: ${b}`)
      renameSync(a, b)
      done.push([from, to])
    }
  } catch (err) {
    for (const [from, to] of done.reverse()) renameSync(path.join(dir, to), path.join(dir, from))
    throw err
  }
}

/** Writes the new places in the database, in one go. */
function record(db: Database.Database, moveId: number, status: "done" | "undone", id: number, dir: string, files: Pair[]) {
  db.transaction(() => {
    // A model gone from the disk may still hold this address.
    db.prepare("UPDATE models SET path = path || '#' || id WHERE path = ? AND id != ? AND missing_since IS NOT NULL").run(dir, id)
    const { path: before } = db.prepare("SELECT path FROM models WHERE id = ?").get(id) as { path: string }
    db.prepare("UPDATE models SET path = ?, updated_at = datetime('now'), organized_at = datetime('now') WHERE id = ?").run(dir, id)
    // Its last identification can still be undone from its new place.
    db.prepare("UPDATE identify_moves SET to_path = ? WHERE model_id = ? AND to_path = ? AND undone_at IS NULL").run(dir, id, before)
    const set = db.prepare("UPDATE model_files SET rel_path = ? WHERE model_id = ? AND rel_path = ?")
    for (const [from, to] of files) set.run(to, id, from)
    db.prepare("UPDATE organize_moves SET status = ? WHERE id = ?").run(status, moveId)
    refreshCover(db, id)
    indexModel(db, id)
  })()
}

/** Applies the plan of one model. Returns null when there is nothing to change. */
export function organizeModel(id: number, filesOnly = false): Plan | null {
  const db = getDb()
  const plan = planModel(id, filesOnly)
  if (!plan) return null
  if (readMeta(plan.from)?.locks.files) return null
  const sheetFile = path.join(plan.from, SHEET_FILE)
  const before = plan.files.length && existsSync(sheetFile) ? readFileSync(sheetFile, "utf8") : null
  const after = before === null ? null : renameInSheet(before, plan.files)
  const moveId = Number(db.prepare("INSERT INTO organize_moves (model_id, from_path, to_path, files_json, sheet_before, status) VALUES (?, ?, ?, ?, ?, 'pending')")
    .run(id, plan.from, plan.to, JSON.stringify(plan.files), after === before ? null : before).lastInsertRowid)
  try {
    renameFiles(plan.from, plan.files)
    try {
      if (after !== before) write(sheetFile, after!)
      moveFolder(plan.from, plan.to)
    } catch (err) {
      renameFiles(plan.from, backwards(plan.files))
      if (after !== before) write(sheetFile, before!)
      throw err
    }
  } catch (err) {
    db.prepare("DELETE FROM organize_moves WHERE id = ?").run(moveId)
    throw err
  }
  record(db, moveId, "done", id, plan.to, plan.files)
  if (plan.to !== plan.from) pruneEmpty(path.dirname(plan.from), path.resolve(config.libraryPath))
  return plan
}

interface Move { id: number; model_id: number; from_path: string; to_path: string; files_json: string; sheet_before: string | null; status: string }

/** Puts a model back under its former names; the organizer then leaves it alone. */
export function undoOrganize(moveId: number) {
  const db = getDb()
  const mv = db.prepare("SELECT * FROM organize_moves WHERE id = ? AND status = 'done'").get(moveId) as Move | undefined
  if (!mv) throw new Error("already undone")
  const m = db.prepare("SELECT path FROM models WHERE id = ? AND missing_since IS NULL").get(mv.model_id) as { path: string } | undefined
  if (m?.path !== mv.to_path) throw new Error("this model has moved since")
  const back = backwards(JSON.parse(mv.files_json) as Pair[])
  if (mv.from_path !== mv.to_path) moveFolder(mv.to_path, mv.from_path)
  try {
    renameFiles(mv.from_path, back)
  } catch (err) {
    if (mv.from_path !== mv.to_path) moveFolder(mv.from_path, mv.to_path)
    throw err
  }
  if (mv.sheet_before !== null) write(path.join(mv.from_path, SHEET_FILE), mv.sheet_before)
  const meta = readMeta(mv.from_path) ?? { version: 1 as const, locks: {} }
  saveMeta(mv.from_path, { ...meta, locks: { ...meta.locks, files: true } })
  record(db, moveId, "undone", mv.model_id, mv.from_path, back)
  db.prepare("UPDATE models SET names_kept = 1 WHERE id = ?").run(mv.model_id)
  if (mv.from_path !== mv.to_path) pruneEmpty(path.dirname(mv.to_path), path.resolve(config.libraryPath))
}

/** After a crash or a power cut: a folder already moved is recorded, the others get their names back. */
export function finishOrganize(): number {
  const db = getDb()
  const left = db.prepare("SELECT * FROM organize_moves WHERE status = 'pending' ORDER BY id").all() as Move[]
  for (const mv of left) {
    const files = JSON.parse(mv.files_json) as Pair[]
    try {
      const moved = mv.from_path !== mv.to_path && existsSync(mv.to_path) && !existsSync(mv.from_path)
      if (moved) { record(db, mv.id, "done", mv.model_id, mv.to_path, files); continue }
      if (!existsSync(mv.from_path)) continue // share not mounted yet: next start
      for (const [b, a] of backwards(files)) if (!existsSync(path.join(mv.from_path, a)) && existsSync(path.join(mv.from_path, b))) renameSync(path.join(mv.from_path, b), path.join(mv.from_path, a))
      if (mv.sheet_before !== null) write(path.join(mv.from_path, SHEET_FILE), mv.sheet_before)
      db.prepare("DELETE FROM organize_moves WHERE id = ?").run(mv.id)
    } catch (err) {
      console.error(`[robot] unfinished move ${mv.from_path}: ${(err as Error).message}`)
    }
  }
  return left.length
}

/** Still being scanned, maybe by the interface: folders must not move. */
export function scanning(db: Database.Database): boolean {
  const row = db.prepare("SELECT value FROM scan_state WHERE key = 'scanning'").get() as { value: string } | undefined
  return !!row && Date.now() - Number(row.value) < 120_000
}

/** Models changed since the organizer last looked at them. */
export const TO_ORGANIZE = "missing_since IS NULL AND held = 0 AND names_kept = 0 AND (organized_at IS NULL OR organized_at < updated_at)"

/** One round, for at most `budgetMs`. */
export async function organize(budgetMs: number): Promise<{ changed: number; left: number }> {
  const db = getDb()
  const until = Date.now() + budgetMs
  let changed = 0
  while (Date.now() < until && !scanning(db)) {
    const ids = (db.prepare(`SELECT id FROM models WHERE ${TO_ORGANIZE} ORDER BY id LIMIT 25`).all() as Array<{ id: number }>).map((r) => r.id)
    if (!ids.length) return { changed, left: 0 }
    for (const id of ids) {
      try {
        if (organizeModel(id)) changed++
      } catch (err) {
        console.warn(`[robot] organize ${id}: ${(err as Error).message}`)
      }
      db.prepare("UPDATE models SET organized_at = datetime('now') WHERE id = ?").run(id)
    }
    await new Promise<void>((r) => setImmediate(r))
  }
  return { changed, left: (db.prepare(`SELECT COUNT(*) AS n FROM models WHERE ${TO_ORGANIZE}`).get() as { n: number }).n }
}

/** New rules for names: applied to what was read before, without reading the disks again. */
function refreshNames(db: Database.Database) {
  const set = db.prepare("UPDATE models SET name = ?, updated_at = datetime('now') WHERE id = ?")
  const typed = new Set((db.prepare("SELECT model_id AS id FROM identify_moves WHERE by = 'user' AND undone_at IS NULL").all() as Array<{ id: number }>).map((r) => r.id))
  for (const m of db.prepare(`SELECT ${COLUMNS}, mesh_count FROM models WHERE missing_since IS NULL AND held = 0`).all() as Array<Row & { mesh_count: number }>) {
    if (!m.mesh_count && PICTURES.test(path.basename(m.path))) { db.prepare("UPDATE models SET missing_since = datetime('now') WHERE id = ?").run(m.id); continue }
    if (typed.has(m.id)) continue
    const name = cleanName(m.name, { license: m.license, creator: m.creator, collection: m.collection })
    if (name !== m.name) { set.run(name, m.id); indexModel(db, m.id) }
  }
}

/** To raise when the naming rules change: every model is then checked again. */
const RULES = "4"

export async function organizeLoop() {
  // Corrections name folders: they go before anything that renames them.
  const { applyCorrections, correcting } = await import("./corrections")
  try { await applyCorrections() } catch (err) { console.error("[robot] corrections:", (err as Error).message) }
  const db = getDb(), seen = db.prepare("SELECT value FROM scan_state WHERE key = 'organize_rules'").get() as { value: string } | undefined
  if (seen?.value !== RULES) {
    if (getMode(db, "identify") !== "off" || getMode(db, "organize") !== "off") {
      const n = undoFalseCreators(db)
      if (n) console.log(`[robot] ${n} wrong identification(s) undone`)
      refreshNames(db)
    }
    db.prepare("UPDATE models SET organized_at = NULL").run()
    db.prepare("INSERT INTO scan_state (key, value) VALUES ('organize_rules', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(RULES)
  }
  for (;;) {
    let pause = 10_000
    try {
      if (!correcting() && getMode(getDb(), "organize") === "auto") {
        const { changed, left } = await organize(5000)
        if (changed) console.log(`[robot] organizer: ${changed} model(s) renamed or moved, ${left} left to check`)
        if (left) pause = 300
      }
    } catch (err) {
      console.error("[robot] organizer:", (err as Error).message)
      pause = 60_000
    }
    await new Promise((r) => setTimeout(r, pause))
  }
}
