import { existsSync, lstatSync, mkdirSync, promises as fs, readdirSync, renameSync, rmSync } from "node:fs"
import path from "node:path"
import type Database from "better-sqlite3"
import { getDb } from "../shared/db"
import { ASIDE, askFor, asideFolders, besideLibrary, disk, quiet, saveMeasure, say } from "../shared/chores"
import type { Chore } from "../shared/chores"
import { spareSupports } from "../shared/supports"
import { correcting, refresh, reindex, takeOut } from "./corrections"
import { ARCHIVE, VOLUME, unpackArchive } from "./drops"
import { listFiles } from "./inventory"
import { scanning } from "./organize"

const free = (dir: string, name: string) => {
  const ext = path.extname(name), stem = name.slice(0, name.length - ext.length)
  let to = path.join(dir, name)
  for (let n = 2; existsSync(to); n++) to = path.join(dir, `${stem} (${n})${ext}`)
  return to
}

/** Opens the archives of a model where they stand. The archives themselves go to _restes. */
export async function openArchives(db: Database.Database, id: number): Promise<number> {
  const m = db.prepare("SELECT id, path, held FROM models WHERE id = ? AND missing_since IS NULL").get(id) as { id: number; path: string; held: number } | undefined
  if (!m) throw new Error("model not found")
  const files = listFiles(m.path), archives = files.filter((f) => ARCHIVE.test(f.rel) && !VOLUME.test(f.rel))
  if (!archives.length) throw new Error("no archive")
  const size = files.filter((f) => ARCHIVE.test(f.rel) || VOLUME.test(f.rel)).reduce((n, f) => n + f.size, 0), room = disk()
  if (room && room.free < size * 4) throw new Error("disk full")
  const leftovers = path.join(besideLibrary(), "_restes", path.relative(besideLibrary(), m.path))
  for (const f of archives) {
    const file = path.join(m.path, f.rel), dir = path.dirname(file)
    const stem = path.basename(file).replace(ARCHIVE, "").replace(/\.part0*1$/i, "")
    const tmp = path.join(dir, `.${stem}.open`)
    rmSync(tmp, { recursive: true, force: true })
    try { await unpackArchive(file, tmp) } catch (err) { rmSync(tmp, { recursive: true, force: true }); throw err }
    renameSync(tmp, free(dir, stem))
    for (const name of readdirSync(dir)) {
      if (name !== path.basename(file) && !(VOLUME.test(name) && name.startsWith(`${stem}.`))) continue
      const aside = path.join(leftovers, path.relative(m.path, dir))
      mkdirSync(aside, { recursive: true })
      renameSync(path.join(dir, name), free(aside, name))
    }
  }
  reindex(db, m.id)
  return archives.length
}

/** Supported files of these models, out of the library. */
async function dropSupports(db: Database.Database, ids: number[]) {
  const beside = besideLibrary(), to = existsSync(path.join(beside, "_presupportes")) ? "_presupportes" : "_presupported"
  let moved = 0
  for (const [i, id] of ids.entries()) {
    say(db, { what: "supports", done: i, total: ids.length })
    const m = db.prepare("SELECT path FROM models WHERE id = ? AND missing_since IS NULL").get(id) as { path: string } | undefined
    if (!m) continue
    const spare = spareSupports(listFiles(m.path).map((f) => ({ rel_path: f.rel, size: f.size })))
    if (!spare.length) continue
    moved += (await takeOut(db, spare.map((f) => path.relative(beside, path.join(m.path, f.rel_path))), to)).moved
    await refresh()
    reindex(db, id)
  }
  return moved
}

/** Deletes for good a folder of things set aside, when someone asked for it by its name. */
async function empty(name: string) {
  const dir = path.join(besideLibrary(), name)
  if (!ASIDE.includes(name) || !existsSync(dir) || !lstatSync(dir).isDirectory()) throw new Error("not a folder set aside")
  for (const e of await fs.readdir(dir)) await fs.rm(path.join(dir, e), { recursive: true, force: true, maxRetries: 3 })
}

async function weigh(dir: string): Promise<{ files: number; bytes: number }> {
  const sum = { files: 0, bytes: 0 }
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) { const s = await weigh(full); sum.files += s.files; sum.bytes += s.bytes }
    else if (e.isFile()) { sum.files++; sum.bytes += (await fs.lstat(full).catch(() => null))?.size ?? 0 }
  }
  return sum
}
export async function measure(db: Database.Database) {
  const folders: Record<string, { files: number; bytes: number }> = {}
  for (const name of asideFolders()) folders[name] = await weigh(path.join(besideLibrary(), name))
  saveMeasure(db, folders)
}

/** One request. Nothing moves while the library is being read. */
export async function nextChore(): Promise<boolean> {
  const db = getDb()
  const c = db.prepare("SELECT * FROM chores WHERE status = 'waiting' ORDER BY id LIMIT 1").get() as Chore | undefined
  if (!c || (c.kind !== "measure" && (scanning(db) || correcting()))) return false
  db.prepare("UPDATE chores SET status = 'working' WHERE id = ?").run(c.id)
  say(db, { what: c.kind }, true)
  const p = JSON.parse(c.payload_json)
  let status = "done", note: string | null = null
  try {
    if (c.kind === "open") note = String(await openArchives(db, Number(p.id)))
    else if (c.kind === "supports") note = String(await dropSupports(db, p.ids))
    else if (c.kind === "empty") await empty(String(p.folder))
    else await measure(db)
  } catch (err) { status = "failed"; note = (err as Error).message }
  db.prepare("UPDATE chores SET status = ?, note = ?, finished_at = datetime('now') WHERE id = ?").run(status, note, c.id)
  if (c.kind !== "measure") askFor(db, "measure")
  quiet(db)
  return true
}

export async function choresLoop() {
  const db = getDb()
  // Stopped half-way: opening, moving and emptying all start again where they were.
  db.exec("UPDATE chores SET status = 'waiting' WHERE status = 'working'; DELETE FROM chores WHERE finished_at < datetime('now', '-30 days')")
  quiet(db)
  for (;;) {
    let busy = false
    try { busy = await nextChore() } catch (err) { console.error("[robot] chores:", (err as Error).message) }
    if (!busy) await new Promise((r) => setTimeout(r, 3000))
  }
}
