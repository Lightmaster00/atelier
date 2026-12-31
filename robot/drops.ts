import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync } from "node:fs"
import path from "node:path"
import AdmZip from "adm-zip"
import type Database from "better-sqlite3"
import { getDb } from "../shared/db"
import { creatorOf, dropName, isHousehold, licenseFromText, saysNothing, withoutLicense } from "../shared/guess"
import { folderName } from "../shared/identify"
import { UNKNOWN_CREATOR } from "../shared/library"
import { cleanName, licenseIn } from "../shared/names"
import { MESH_EXTS } from "./completeness"
import { config } from "./config"
import { destination, knownCreators, moveFolder } from "./identify"
import { IMAGE_EXTS, listFiles, scanOne } from "./inventory"
import { extractFromFolderName, readInfoNfo } from "./licenses"
import { writeMeta, writeMetaLocked } from "./meta"
import { organizeModel } from "./organize"
import { handOver } from "./owner"
import { readSheet } from "./sheet"
import { classifyType } from "./types"

/**
 * Raw files becoming models: sent from the browser, or put in the arrival
 * folder. Archives are opened, the folder is named and filed, the model shows
 * up at once; the identification robot completes it later if it is switched on.
 */
export interface DropOptions { name?: string; license?: string; creator?: string; split?: boolean; force?: boolean }
interface Drop { id: number; name: string; source_path: string | null; options_json: string }

export const ARCHIVE = /\.(zip|rar|7z|tar|tgz|tar\.gz)$/i
/** Second and following volumes: read together with the first one. */
export const VOLUME = /\.(part0*([2-9]|1\d|[2-9]\d)\.rar|r\d\d|z\d\d|7z\.0*([2-9]|\d\d+))$/i
const JUNK = new Set(["__MACOSX", ".DS_Store", "Thumbs.db", "desktop.ini"])
const DONE_FOLDER = "_integrated"

export const dropFolder = (id: number) => path.join(config.depotPath, String(id))
class DropError extends Error {}

function run(command: string, args: string[]): Promise<{ code: number | null; error: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(command, args, { env: { ...process.env, LC_ALL: "C.UTF-8" }, stdio: ["ignore", "ignore", "pipe"] })
    let error = ""
    p.stderr.on("data", (d) => { if (error.length < 2000) error += d })
    p.on("error", reject)
    p.on("close", (code) => resolve({ code, error }))
  })
}

async function extract(archive: string, into: string) {
  mkdirSync(into, { recursive: true })
  try {
    const { code, error } = await run("bsdtar", ["-x", "-f", archive, "-C", into, "--no-same-permissions", "--no-same-owner"])
    if (code !== 0) throw new DropError(/passphrase|encrypt|password/i.test(error) ? "password" : "archive")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
    // Outside the official image bsdtar may be missing: .zip still works.
    if (!/\.zip$/i.test(archive)) throw new DropError("archive")
    try { new AdmZip(archive).extractAllTo(into, false) } catch { throw new DropError("archive") }
  }
}

/** Opens every archive where it stands (two levels), and removes what is no model file: links, system leftovers. */
async function open(dir: string, level = 0): Promise<void> {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    const stat = lstatSync(full)
    if (JUNK.has(name) || name.startsWith("._") || stat.isSymbolicLink()) { rmSync(full, { recursive: true, force: true }); continue }
    if (stat.isDirectory()) { await open(full, level); continue }
    if (!ARCHIVE.test(name) || VOLUME.test(name) || level >= 2) continue
    const stem = name.replace(ARCHIVE, "").replace(/\.part0*1$/i, "")
    const tmp = path.join(dir, `.${stem}.open`)
    rmSync(tmp, { recursive: true, force: true })
    await extract(full, tmp)
    let target = path.join(dir, stem)
    for (let n = 2; existsSync(target); n++) target = path.join(dir, `${stem} ${n}`)
    renameSync(tmp, target)
    rmSync(full)
    for (const other of readdirSync(dir)) if (VOLUME.test(other) && other.startsWith(stem)) rmSync(path.join(dir, other))
    await open(target, level + 1)
  }
}

/** One archive into a new folder, archives inside included. The archive is left where it is. */
export async function unpackArchive(archive: string, into: string) {
  await extract(archive, into)
  await open(into, 1)
}

const meshesOf = (dir: string) => listFiles(dir).filter((f) => MESH_EXTS.has(f.ext) && f.size > 0)

/** “pack/pack/files…”: down to the folder that holds something. */
function innermost(dir: string): string[] {
  const names: string[] = []
  for (;;) {
    const entries = readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith("."))
    if (entries.length !== 1 || !entries[0]!.isDirectory()) return [dir, ...names]
    dir = path.join(dir, entries[0]!.name)
    names.unshift(entries[0]!.name)
  }
}

function fingerprint(file: string): string {
  const hash = createHash("sha256"), fd = openSync(file, "r"), buffer = Buffer.allocUnsafe(1 << 20)
  try { for (let n; (n = readSync(fd, buffer, 0, buffer.length, null)) > 0;) hash.update(buffer.subarray(0, n)) } finally { closeSync(fd) }
  return hash.digest("hex")
}

/** Model that already holds every one of these files, byte for byte. Contents are read only when all the sizes match. */
export function findSame(db: Database.Database, dir: string): number | null {
  const meshes = meshesOf(dir).slice(0, 300)
  const holders = db.prepare("SELECT DISTINCT f.model_id AS id FROM model_files f JOIN models m ON m.id = f.model_id WHERE f.size = ? AND f.ext = ? AND m.missing_since IS NULL")
  let candidates: number[] | null = null
  for (const f of [...meshes].sort((a, b) => b.size - a.size)) {
    const found = new Set((holders.all(f.size, f.ext) as Array<{ id: number }>).map((r) => r.id))
    candidates = candidates ? candidates.filter((id) => found.has(id)) : [...found]
    if (!candidates.length) return null
  }
  const mine = new Map<string, string>()
  const same = db.prepare("SELECT m.path, f.rel_path FROM model_files f JOIN models m ON m.id = f.model_id WHERE f.model_id = ? AND f.size = ? AND f.ext = ?")
  for (const id of (candidates ?? []).slice(0, 50)) {
    const all = meshes.every((f) => (same.all(id, f.size, f.ext) as Array<{ path: string; rel_path: string }>).some((r) => {
      if (!mine.has(f.rel)) mine.set(f.rel, fingerprint(path.join(dir, f.rel)))
      try { return fingerprint(path.join(r.path, r.rel_path)) === mine.get(f.rel) } catch { return false }
    }))
    if (all && meshes.length) return id
  }
  return null
}

/** Category folder already used for this type in the library, else the most common one. */
function categoryFor(db: Database.Database, name: string): string {
  const most = (where: string, ...args: string[]) => (db.prepare(`SELECT category FROM models WHERE ${where} category > '' AND missing_since IS NULL AND held = 0 GROUP BY category ORDER BY COUNT(*) DESC LIMIT 1`).get(...args) as { category: string } | undefined)?.category
  if (isHousehold(name) && db.prepare("SELECT 1 FROM models WHERE category = 'home' AND missing_since IS NULL").get()) return "home"
  return most("type = ? AND", classifyType("", name)) ?? most("") ?? "figures"
}

/** Names, files and indexes one prepared folder. Returns the id of the model. */
function integrate(db: Database.Database, dir: string, rawNames: string[], options: DropOptions): number {
  const sheet = readSheet(dir), nfo = readInfoNfo(dir)
  const meshes = meshesOf(dir)
  const biggest = [...meshes].sort((a, b) => b.size - a.size)[0]!
  // A name with spaces was written by someone; “iron-man-v2-1234” by a website.
  const raw = options.name || sheet?.name || [...rawNames].sort((a, b) => Number(/\s/.test(b)) - Number(/\s/.test(a))).map(dropName).find((n) => !saysNothing(n)) || dropName(path.basename(biggest.rel)) || "Model"

  const licenses = (db.prepare("SELECT license FROM models WHERE license > '' AND missing_since IS NULL GROUP BY license ORDER BY COUNT(*) DESC").all() as Array<{ license: string }>).map((r) => r.license)
  const characters = db.prepare("SELECT DISTINCT character_name AS name, license FROM models WHERE character_name > '' AND license > '' AND missing_since IS NULL").all() as Array<{ name: string; license: string }>
  const text = [raw, ...rawNames.map(dropName), path.basename(biggest.rel, biggest.ext)].join(" / ")
  const license = options.license || sheet?.license || nfo?.series || extractFromFolderName(raw).license || licenseIn(text, licenses) || licenseFromText(text, licenses, characters) || ""
  const local = { name: raw, creator: null, license: license || null, collection: null, files: meshes.slice(0, 200).map((f) => f.rel) }
  const known = knownCreators(db)
  const written = [raw, ...rawNames.map((n) => n.replace(ARCHIVE, "").replaceAll("_", " "))]
  const creator = options.creator || (sheet?.creator && !/^(unknown.*|inconnu)$/i.test(sheet.creator) ? sheet.creator : "") || written.map((name) => creatorOf({ ...local, name }, known)).find(Boolean) || ""

  let name = options.name || withoutLicense(cleanName(raw, { license, creator }), license)
  if (creator && !options.name) name = name.replace(/\s+by\s+\S.*$/i, "").trim() || name
  const category = sheet?.category && db.prepare("SELECT 1 FROM models WHERE category = ?").get(sheet.category) ? sheet.category : categoryFor(db, name)
  if (options.license || options.creator) writeMetaLocked(dir, { license: options.license ?? "", creator: options.creator ?? "" })
  writeMeta(dir, { license, creator: creator || UNKNOWN_CREATOR })

  const target = destination({ category, path: dir }, { name: folderName(name), creator: creator || "Unknown Creator", license, collection: sheet?.collection || "Uncategorized" })
  moveFolder(dir, target)
  handOver(target, true)
  const id = scanOne(target)
  try { organizeModel(id, true) } catch (err) { console.warn(`[robot] file names of ${target}: ${(err as Error).message}`) }
  // Drawn and measured before the rest of the library.
  db.prepare("INSERT OR IGNORE INTO preview_requests (model_id) VALUES (?)").run(id)
  return id
}

async function handle(db: Database.Database, d: Drop) {
  const options = JSON.parse(d.options_json) as DropOptions
  const work = dropFolder(d.id)
  const finish = (status: string, modelId: number | null, note: string | null) =>
    db.prepare("UPDATE drops SET status = ?, model_id = ?, note = ?, finished_at = datetime('now') WHERE id = ?").run(status, modelId, note, d.id)
  try {
    if (d.source_path) {
      // The original stays in the arrival folder until its model is in the library.
      if (!existsSync(d.source_path)) throw new DropError("gone")
      rmSync(work, { recursive: true, force: true })
      mkdirSync(work, { recursive: true })
      for (const source of companions(d.source_path)) copyChecked(source, path.join(work, path.basename(source)))
    }
    if (!existsSync(work)) throw new DropError("gone")
    await open(work)
    const [root, ...wrappers] = innermost(work)
    if (!meshesOf(root!).length) throw new DropError("empty")

    const parts = options.split ? readdirSync(root!, { withFileTypes: true }).filter((e) => e.isDirectory() && meshesOf(path.join(root!, e.name)).length).map((e) => e.name) : []
    if (parts.length > 1) {
      let added = 0, known = 0, last: number | null = null
      for (const part of parts) {
        const [dir, ...inner] = innermost(path.join(root!, part))
        if (!options.force && findSame(db, dir!) !== null) { known++; continue }
        last = integrate(db, dir!, [part, ...inner], { license: options.license, creator: options.creator })
        added++
      }
      finish("done", added === 1 ? last : null, JSON.stringify({ added, known }))
    } else {
      const same = options.force ? null : findSame(db, root!)
      if (same !== null) {
        if (d.source_path) rmSync(work, { recursive: true, force: true })
        finish("duplicate", same, null)
        return
      }
      // integrate() renames the folder itself: the files must have one of their own.
      let dir = root!
      if (dir === work) {
        dir = path.join(config.depotPath, `${d.id}.model`)
        rmSync(dir, { recursive: true, force: true })
        renameSync(work, dir)
      }
      const id = integrate(db, dir, [d.name, ...wrappers], options)
      finish("done", id, null)
    }
    rmSync(work, { recursive: true, force: true })
    if (d.source_path) putAway(d.source_path)
  } catch (err) {
    if (!(err instanceof DropError)) console.error(`[robot] drop “${d.name}”:`, (err as Error).message)
    const moved = path.join(config.depotPath, `${d.id}.model`)
    if (existsSync(moved) && !existsSync(work)) renameSync(moved, work)
    if (d.source_path) rmSync(work, { recursive: true, force: true })
    finish("failed", null, err instanceof DropError ? err.message : (err as Error).message.slice(0, 300))
  }
}

function copyChecked(from: string, to: string) {
  cpSync(from, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true })
  if (weigh(from).size !== weigh(to).size) throw new Error(`size differs after the copy: ${from}`)
}

/** An archive is kept apart; files now in the library do not need a second copy. */
function putAway(source: string) {
  if (!ARCHIVE.test(source)) {
    for (const f of companions(source)) rmSync(f, { recursive: true, force: true })
    return
  }
  const folder = path.join(path.dirname(source), DONE_FOLDER)
  mkdirSync(folder, { recursive: true })
  for (const f of companions(source)) {
    const { name, ext } = path.parse(f)
    let target = path.join(folder, name + ext)
    for (let n = 2; existsSync(target); n++) target = path.join(folder, `${name} (${n})${ext}`)
    renameSync(f, target)
  }
}

/** Processes what waits, oldest first. One drop at a time. */
export async function processDrops(): Promise<number> {
  const db = getDb()
  let n = 0
  for (;;) {
    const d = db.prepare("SELECT id, name, source_path, options_json FROM drops WHERE status = 'waiting' ORDER BY id LIMIT 1").get() as Drop | undefined
    if (!d) return n
    db.prepare("UPDATE drops SET status = 'working' WHERE id = ?").run(d.id)
    await handle(db, d)
    n++
  }
}

// ---------------------------------------------------------------- arrival folder

/** A photo with the same name, or the other volumes of an archive, come along. */
function companions(source: string): string[] {
  if (statSync(source).isDirectory()) return [source]
  const dir = path.dirname(source), name = path.basename(source)
  const stem = (ARCHIVE.test(name) ? name.replace(ARCHIVE, "").replace(/\.part0*1$/i, "") : path.parse(name).name).toLowerCase()
  return [source, ...readdirSync(dir).filter((f) => f !== name && ((IMAGE_EXTS.has(path.extname(f).toLowerCase()) && path.parse(f).name.toLowerCase() === stem) || (VOLUME.test(f) && ARCHIVE.test(name) && f.toLowerCase().startsWith(`${stem}.`)))).map((f) => path.join(dir, f))]
}

function weigh(entry: string): { size: number; newest: number; files: number } {
  const stat = lstatSync(entry)
  if (!stat.isDirectory()) return { size: stat.size, newest: stat.mtimeMs, files: 1 }
  return readdirSync(entry).map((e) => weigh(path.join(entry, e))).reduce((a, b) => ({ size: a.size + b.size, newest: Math.max(a.newest, b.newest), files: a.files + b.files }), { size: 0, newest: stat.mtimeMs, files: 0 })
}

const watched = new Map<string, string>()
/** Queues what is in the arrival folder, once it has stopped changing between two rounds. */
export function watchArrivals(): number {
  if (!config.arriveePath || !existsSync(config.arriveePath)) return 0
  const db = getDb()
  const known = db.prepare("SELECT 1 FROM drops WHERE source_path = ? AND (source_mark = ? OR status IN ('waiting', 'working'))")
  let queued = 0
  for (const name of readdirSync(config.arriveePath)) {
    if (name.startsWith(".") || name === DONE_FOLDER || JUNK.has(name) || VOLUME.test(name) || /\.(part|crdownload|download|tmp|partial|!qb|aria2)$/i.test(name)) continue
    const full = path.join(config.arriveePath, name)
    try {
      const folder = statSync(full).isDirectory()
      if (!folder && !ARCHIVE.test(name) && !MESH_EXTS.has(path.extname(name).toLowerCase())) continue
      const w = weigh(full)
      if (!w.files) continue
      const mark = `${w.files}/${w.size}/${Math.trunc(w.newest)}`
      if (known.get(full, mark)) continue
      if (watched.get(full) !== mark) { watched.set(full, mark); continue }
      watched.delete(full)
      db.prepare("INSERT INTO drops (name, status, source_path, source_mark) VALUES (?, 'waiting', ?, ?)").run(name, full, mark)
      queued++
    } catch (err) {
      console.error(`[robot] arrival: ${name}:`, (err as Error).message)
    }
  }
  return queued
}

/** At startup: interrupted work starts again, abandoned uploads go away. */
export function resumeDrops() {
  const db = getDb()
  for (const { id } of db.prepare("SELECT id FROM drops WHERE status = 'working'").all() as Array<{ id: number }>) {
    const moved = path.join(config.depotPath, `${id}.model`)
    if (existsSync(moved) && !existsSync(dropFolder(id))) renameSync(moved, dropFolder(id))
    db.prepare("UPDATE drops SET status = 'waiting' WHERE id = ?").run(id)
  }
  for (const { id } of db.prepare("SELECT id FROM drops WHERE status = 'uploading' AND created_at < datetime('now', '-2 days')").all() as Array<{ id: number }>) {
    rmSync(dropFolder(id), { recursive: true, force: true })
    db.prepare("DELETE FROM drops WHERE id = ?").run(id)
  }
}

export async function dropsLoop() {
  for (;;) {
    try {
      const n = await processDrops()
      if (n) console.log(`[robot] ${n} drop(s) processed`)
    } catch (err) {
      console.error("[robot] drops:", (err as Error).message)
    }
    await new Promise((r) => setTimeout(r, 2500))
  }
}
