import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import type Database from "better-sqlite3"
import { getDb } from "../shared/db"
import { dropName, saysNothing } from "../shared/guess"
import { creatorInside, folderName, normalize } from "../shared/identify"
import { knownCreator, refreshCover, thumbKey, UNKNOWN_CREATOR } from "../shared/library"
import { cleanName, licenseIn } from "../shared/names"
import { detectCompleteness, MESH_EXTS } from "./completeness"
import { quiet, say } from "../shared/chores"
import { config } from "./config"
import { content } from "./content"
import { applyIdentity, destination, knownCreators, stillStands, moveFolder, pruneEmpty, undoMove } from "./identify"
import { listFiles, scanLibrary, scanOne } from "./inventory"
import { handOver } from "./owner"
import { readMeta, saveMeta } from "./meta"
import { organizeModel, scanning } from "./organize"

/**
 * Many corrections at once, from a file: `.corrections/<name>.json`, in the library or next to it,
 * `{ "items": [ … ] }`. The result of each one is written in
 * `<name>.result.json`. Nothing is deleted: exact copies are set aside in
 * `_doublons`, next to the library.
 *
 *   { "op": "set", "path", "name"?, "creator"?, "license"?, "collection"?, "category"? }
 *   { "op": "split", "path", "items"?: { "<sub-folder>": { "name"?, "license"? } | false } }
 *   { "op": "merge", "paths", "name", "creator"?, "license"? }
 *   { "op": "gather", "path", "from", "sub"? }  the files of `from` that `path` lacks join it
 *   { "op": "hold", "path", "name"?, "license"? }  back among the models to identify
 *   { "op": "unpack", "path" }  a pack of figures, one folder each: creators read in the files
 *   { "op": "assemble", "figures": [{ "name", "license", "creator"?, "collection"?, "category"?, "files": [[from, to]] }] }  figures in pieces, paths beside the library
 *   { "op": "adopt", "path", "files": [[from, to]] }  photos or parts found elsewhere join a model
 *   { "op": "aside", "files": [path], "to": "_presupported" }  files of models go to a folder beside the library; a model keeps something to print
 *   { "op": "list", "path": "parts/figures" }  the files of every model under a folder, beside the library
 *   { "op": "scan" }  reads the folders again now
 *   { "op": "tidy", "skip"?: ["functional"] }  files and pictures of no model go to `_restes`, empty folders go
 *   { "op": "duplicates" }
 *   { "op": "restore", "path": "<name>" }  brings back the copies set aside by <name>.json
 */
interface Values { name?: string; creator?: string; license?: string; collection?: string; category?: string }
export interface Correction extends Values { op: string; path?: string; from?: string; to?: string; sub?: string; paths?: string[]; skip?: string[]; figures?: Figure[]; files?: Array<[string, string] | string>; items?: Record<string, Values | false> }
interface Row { id: number; path: string; name: string; category: string; license: string | null; creator: string | null; collection: string | null; held: number; mesh_count: number; total_size: number }

const COLUMNS = "id, path, name, category, license, creator, collection, held, mesh_count, total_size"
const rootDir = () => path.resolve(config.libraryPath)
const inLibrary = (p: string) => p.startsWith(rootDir() + path.sep)
const sleep = () => new Promise<void>((r) => setImmediate(r))
const key = (p: string) => p.normalize("NFC").toLowerCase()

function locate(db: Database.Database, rel: string): Row {
  const dirs = [rootDir(), ...(config.identifyPath ? [path.resolve(config.identifyPath)] : [])]
  for (const dir of dirs) {
    const exact = db.prepare(`SELECT ${COLUMNS} FROM models WHERE path = ? AND missing_since IS NULL`).get(path.join(dir, rel)) as Row | undefined
    if (exact) return exact
  }
  // Accents are not always written the same way from one computer to another.
  const wanted = new Set(dirs.map((d) => key(path.join(d, rel))))
  const row = (db.prepare(`SELECT ${COLUMNS} FROM models WHERE missing_since IS NULL`).all() as Row[]).find((m) => wanted.has(key(m.path)))
  if (!row) throw new Error("model not found")
  return row
}

async function set(db: Database.Database, m: Row, v: Values): Promise<string> {
  const license = v.license ?? m.license ?? ""
  const creator = v.creator ?? knownCreator(m.creator) ?? ""
  const name = v.name ?? cleanName(m.name, { license, creator, collection: m.collection })
  const r = await applyIdentity(m.id, { name, creator, license, collection: v.collection ?? m.collection ?? "Uncategorized", category: v.category }, null, "user")
  return r.target
}

/** Every sub-folder with meshes becomes a model of the same creator. */
function split(db: Database.Database, m: Row, items: Record<string, Values | false> = {}, named = false): string[] {
  const licenses = (db.prepare("SELECT license FROM models WHERE license > '' AND missing_since IS NULL GROUP BY license ORDER BY COUNT(*) DESC").all() as Array<{ license: string }>).map((r) => r.license)
  const creator = knownCreator(m.creator) ?? ""
  const own = m.license && m.license !== "Original" ? m.license : ""
  const made: string[] = [], creators = knownCreators(db)
  for (const e of readdirSync(m.path, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith("."))) {
    const v = items[e.name] ?? items[e.name.normalize("NFC")] ?? {}
    const from = path.join(m.path, e.name)
    if (v === false || !listFiles(from).some((f) => MESH_EXTS.has(f.ext))) continue
    const by = v.creator ?? (creator || creatorInside(listFiles(from).map((f) => `${e.name}/${f.rel}`), creators) || "")
    const raw = dropName(e.name.replace(/^\d{4}\s*-\s*/, ""))
    const license = v.license ?? (named ? licenseIn(raw, licenses) ?? (own || "Original") : own || licenseIn(raw, licenses) || "Original")
    const name = v.name ?? cleanName(raw, { license, creator: by })
    if (!v.name && (saysNothing(name) || /^(bust|decals?|standard.*|print|sfw|nsfw|fdm|resin|extras?|bases?)$/i.test(name))) continue
    const target = destination({ category: m.category, path: from }, { name: folderName(name), creator: by || "Unknown Creator", license, collection: "Uncategorized" })
    moveFolder(from, target)
    const meta = readMeta(target) ?? { version: 1 as const, locks: {} }
    saveMeta(target, { ...meta, license, creator: by || UNKNOWN_CREATOR, web: { name, creator: by || undefined, license, collection: "Uncategorized", original_name: e.name, by: "user", at: new Date().toISOString().slice(0, 10) } })
    const id = scanOne(target)
    try { organizeModel(id, true) } catch { /* the names of its files wait for the next round */ }
    made.push(path.relative(rootDir(), target))
  }
  if (made.length) {
    if (m.held) db.prepare("DELETE FROM model_files WHERE model_id = ?").run(m.id)
    if (m.held && listFiles(m.path).some((f) => MESH_EXTS.has(f.ext))) indexHeld(db, m)
    else if (listFiles(m.path).some((f) => MESH_EXTS.has(f.ext))) scanOne(m.path)
    else setAside(db, m)
  }
  return made
}

/** A model set aside whose content has changed. */
function indexHeld(db: Database.Database, m: Row) {
  const files = listFiles(m.path)
  const insert = db.prepare("INSERT INTO model_files (model_id, rel_path, ext, size, is_image, geometry_done, thumb) VALUES (?, ?, ?, ?, ?, ?, ?)")
  for (const f of files) {
    const picture = /^\.(jpe?g|png|webp|gif)$/.test(f.ext)
    if (picture || MESH_EXTS.has(f.ext)) insert.run(m.id, f.rel, f.ext, f.size, picture ? 1 : 0, picture ? 1 : 0, picture ? thumbKey(path.join(m.path, f.rel), f.size) : null)
  }
  db.prepare("UPDATE models SET mesh_count = (SELECT COUNT(*) FROM model_files WHERE model_id = @id AND is_image = 0), total_size = @size, render = NULL WHERE id = @id").run({ id: m.id, size: files.reduce((n, f) => n + f.size, 0) })
  refreshCover(db, m.id)
}

/** Reads one model again after its files changed, waiting ones included. */
export function reindex(db: Database.Database, id: number) {
  const m = db.prepare(`SELECT ${COLUMNS} FROM models WHERE id = ?`).get(id) as Row | undefined
  if (!m || !existsSync(m.path)) return
  if (!m.held) { scanOne(m.path); return }
  db.prepare("DELETE FROM model_files WHERE model_id = ?").run(id)
  indexHeld(db, m)
  const files = listFiles(m.path)
  db.prepare("UPDATE models SET completeness = ? WHERE id = ?").run(detectCompleteness({ files }), id)
}

/**
 * “Spawn” that holds “Spawn Sanix”, “Spawn - 3dfigureprint” and three more is no
 * model but a heap: each folder with a signature of its own is filed on its own.
 */
export function separateHeap(db: Database.Database, id: number): string[] {
  const m = db.prepare(`SELECT ${COLUMNS} FROM models WHERE id = ? AND held = 1 AND missing_since IS NULL`).get(id) as Row | undefined
  if (!m || !existsSync(m.path)) return []
  const creators = knownCreators(db), items: Record<string, Values | false> = {}, seen = new Set<string>()
  let named = false, bare = false
  for (const e of readdirSync(m.path, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith("."))) {
    const creator = creatorInside(listFiles(path.join(m.path, e.name)).map((f) => `${e.name}/${f.rel}`), creators)
    items[e.name] = creator ? { creator } : false
    if (creator) { seen.add(normalize(creator)); if (creatorInside([`${e.name}/x.stl`], creators)) named = true }
    else if (listFiles(path.join(m.path, e.name)).some((f) => MESH_EXTS.has(f.ext))) bare = true
  }
  // Several creators, or one that signs its own folder among folders nobody signed.
  return seen.size >= 2 || (named && bare) ? split(db, m, items) : []
}

/** Several folders that are the parts of one model. */
function merge(db: Database.Database, rows: Row[], v: Values & { name: string }): string {
  const first = rows[0]!
  const creator = v.creator ?? knownCreator(first.creator) ?? "", license = v.license ?? first.license ?? ""
  const target = destination({ category: first.category, path: first.path }, { name: folderName(v.name), creator: creator || "Unknown Creator", license, collection: v.collection ?? "Uncategorized" })
  mkdirSync(target, { recursive: true })
  for (const m of rows) moveFolder(m.path, path.join(target, path.basename(m.path)))
  saveMeta(target, { version: 1, locks: {}, license, creator: creator || UNKNOWN_CREATOR, web: { name: v.name, creator: creator || undefined, license, collection: v.collection ?? "Uncategorized", by: "user", at: new Date().toISOString().slice(0, 10) } })
  db.transaction(() => {
    db.prepare("UPDATE models SET path = ?, updated_at = datetime('now') WHERE id = ?").run(target, first.id)
    for (const m of rows.slice(1)) db.prepare("UPDATE models SET missing_since = datetime('now') WHERE id = ?").run(m.id)
  })()
  scanOne(target)
  for (const m of rows) pruneEmpty(path.dirname(m.path), rootDir())
  return target
}

/**
 * Two halves of one model: what the first one lacks joins it, compared byte for
 * byte; what it already has is set aside. `sub`: only that folder of the source.
 */
function gather(db: Database.Database, target: Row, source: Row, sub = ""): { moved: Array<[string, string]>; already: number; aside: string | null } {
  if (source.id === target.id) throw new Error("the same model twice")
  const from = path.join(source.path, sub)
  if (sub && (path.relative(source.path, from).startsWith("..") || !existsSync(from))) throw new Error("no such folder")
  const theirs = listFiles(target.path), bySize = new Map<number, string[]>()
  for (const f of theirs) bySize.get(f.size)?.push(f.rel) ?? bySize.set(f.size, [f.rel])
  const taken = new Map<string, string>() // as a Windows or Mac client sees them
  const take = (rel: string) => { const parts = rel.split(path.sep); for (let i = 1; i <= parts.length; i++) { const p = parts.slice(0, i).join(path.sep); if (!taken.has(key(p))) taken.set(key(p), p) } }
  for (const f of theirs) take(f.rel)
  const known = new Map<string, string>()
  const print = (rel: string) => { let h = known.get(rel); if (!h) known.set(rel, h = content(path.join(target.path, rel))); return h }
  const moved: Array<[string, string]> = []
  let already = 0
  for (const f of listFiles(from).sort((a, b) => a.rel.localeCompare(b.rel))) {
    if (/^(model\.json|\.meta3d\.json)$/i.test(f.rel)) continue
    const file = path.join(from, f.rel), rels = bySize.get(f.size) ?? []
    if (rels.length) { const h = content(file); if (rels.some((r) => print(r) === h)) { already++; continue } }
    let rel = f.rel
    for (let n = 1; taken.has(key(rel)); n++) rel = path.join(n === 1 ? path.basename(source.path) : `${path.basename(source.path)} - ${n}`, f.rel)
    // Same spelling as the folders already there.
    const parent = taken.get(key(path.dirname(rel)))
    if (parent) rel = path.join(parent, path.basename(rel))
    const to = path.join(target.path, rel)
    mkdirSync(path.dirname(to), { recursive: true })
    renameSync(file, to)
    take(rel)
    bySize.get(f.size)?.push(rel) ?? bySize.set(f.size, [rel])
    moved.push([path.join(sub, f.rel), rel])
  }
  handOver(target.path)
  scanOne(target.path)
  let aside: string | null = null
  if (!sub) aside = setAside(db, source)
  else {
    if (listFiles(from).length) {
      aside = path.join(path.dirname(rootDir()), "_doublons", path.relative(rootDir(), from))
      for (let n = 2, base = aside; existsSync(aside); n++) aside = `${base} (${n})`
      moveFolder(from, aside)
    }
    scanOne(source.path)
  }
  db.prepare("UPDATE models SET organized_at = NULL WHERE id = ?").run(target.id)
  return { moved, already, aside }
}

/** Files from beside the library into a model that exists: its photos found elsewhere, a part left behind. */
async function adopt(db: Database.Database, m: Row, files: Array<[string, string]>): Promise<{ moved: number; copies: number; absent: string[]; refused: string[] }> {
  const print = path.dirname(rootDir()), r = { moved: 0, copies: 0, absent: [] as string[], refused: [] as string[] }
  const aside = path.join(print, "_doublons"), left = new Set<string>()
  const put = (file: string, wanted: string) => {
    let to = wanted
    const ext = path.extname(wanted)
    for (let n = 2; existsSync(to); n++) to = `${wanted.slice(0, wanted.length - ext.length)} (${n})${ext}`
    mkdirSync(path.dirname(to), { recursive: true })
    renameSync(file, to)
    left.add(file)
    return to
  }
  // Read once: a big model has thousands of files, and so has the list.
  const place = (file: string, size: number) => `${path.dirname(file)}\0${size}`, there = new Map<string, string[]>()
  const note = (file: string, size: number) => there.set(place(file, size), [...(there.get(place(file, size)) ?? []), file])
  for (const f of listFiles(m.path)) note(path.join(m.path, f.rel), f.size)
  for (const [from, rel] of files) {
    await sleep() // the pages must still answer
    try {
      const file = [from, from.normalize("NFC"), from.normalize("NFD")].map((f) => path.resolve(print, f)).find((f) => f.startsWith(print + path.sep) && existsSync(f))
      if (!file) { r.absent.push(from); continue }
      const wanted = path.resolve(m.path, rel)
      if (!wanted.startsWith(m.path + path.sep) || file.startsWith(m.path + path.sep)) throw new Error("not a place for it")
      const { size } = statSync(file), same = there.get(place(wanted, size)) ?? [] // the resin version may share a part with the other
      if (same.length) { const h = content(file); if (same.some((f) => content(f) === h)) { r.copies++; if ([rootDir(), config.identifyPath && path.resolve(config.identifyPath)].some((x) => x && file.startsWith(x + path.sep))) put(file, path.join(aside, path.relative(print, file))); continue } }
      note(put(file, wanted), size)
      r.moved++
    } catch (err) { r.refused.push(`${from}: ${(err as Error).message}`) }
  }
  // The models they came from: read again, or gone when nothing is left to print.
  for (const o of db.prepare("SELECT id, path FROM models WHERE missing_since IS NULL AND id != ?").all(m.id) as Array<{ id: number; path: string }>) {
    if (![...left].some((x) => x.startsWith(o.path + path.sep))) continue
    hollow(db, o)
    if (inLibrary(o.path)) stale.add(o.path)
  }
  handOver(m.path)
  if (!m.held) { stale.add(m.path); db.prepare("UPDATE models SET organized_at = NULL WHERE id = ?").run(m.id) }
  return r
}

/** Every model under a folder with its files, so nobody has to walk the disks over the network. */
function list(db: Database.Database, under: string): Record<string, Array<[string, number]>> {
  const print = path.dirname(rootDir()), out: Record<string, Array<[string, number]>> = {}
  const files = db.prepare("SELECT rel_path, size FROM model_files WHERE model_id = ? ORDER BY rel_path")
  for (const m of db.prepare("SELECT id, path FROM models WHERE missing_since IS NULL ORDER BY path").all() as Array<{ id: number; path: string }>) {
    const rel = path.relative(print, m.path)
    if (key(rel).startsWith(key(under))) out[rel] = (files.all(m.id) as Array<{ rel_path: string; size: number }>).map((f) => [f.rel_path, f.size])
  }
  return out
}

/** Out of the library, never deleted. */
function setAside(db: Database.Database, m: Row): string {
  const base = m.held && config.identifyPath ? path.resolve(config.identifyPath) : rootDir()
  const wanted = path.join(path.dirname(rootDir()), "_doublons", path.relative(base, m.path))
  let to = wanted
  for (let n = 2; existsSync(to); n++) to = `${wanted} (${n})`
  moveFolder(m.path, to)
  db.prepare("UPDATE models SET path = ?, missing_since = datetime('now') WHERE id = ?").run(to, m.id)
  pruneEmpty(path.dirname(m.path), base)
  return to
}

// ---------------------------------------------------------------- exact copies

const bare = (s: string | null, m: Row) => {
  if (!knownCreator(s)) return "" // “Uncategorized” names nothing
  let t = ` ${normalize((s ?? "").replace(/\s*\(\d+\)$/, ""))} `
  for (const extra of [m.creator, m.license]) if (extra) t = t.replace(` ${normalize(extra)} `, " ")
  return t.replaceAll(" ", "")
}

export interface Copy { copy: string; of: string; meshes: number; size: number; to?: string; note?: string }
/**
 * A model whose every mesh is, byte for byte, in another one is a copy. The
 * fuller one stays, and takes over the creator when only the copy knew it. A
 * figure that is also part of a bundle is no copy, even when the bundle bears
 * the name of its character.
 */
export async function setCopiesAside(db: Database.Database): Promise<Copy[]> {
  const rows = new Map((db.prepare(`SELECT ${COLUMNS} FROM models WHERE missing_since IS NULL AND mesh_count > 0`).all() as Row[]).map((m) => [m.id, m]))
  const files = new Map<number, Array<{ rel: string; k: string }>>()
  const holders = new Map<string, Set<number>>()
  for (const f of db.prepare("SELECT model_id, rel_path, ext, size FROM model_files WHERE is_image = 0 AND size > 0").iterate() as Iterable<{ model_id: number; rel_path: string; ext: string; size: number }>) {
    if (!rows.has(f.model_id) || !MESH_EXTS.has(f.ext)) continue
    const k = `${f.ext}${f.size}`
    files.get(f.model_id)?.push({ rel: f.rel_path, k }) ?? files.set(f.model_id, [{ rel: f.rel_path, k }])
    holders.get(k)?.add(f.model_id) ?? holders.set(k, new Set([f.model_id]))
  }
  const gone = new Set<number>(), out: Copy[] = []
  const rank = (m: Row) => (m.held ? 0 : 4) + (knownCreator(m.creator) ? 2 : 0) + (/\(\d+\)$/.test(m.path) ? 0 : 1)
  const order = [...rows.values()].sort((a, b) => files.get(a.id)!.length - files.get(b.id)!.length || rank(a) - rank(b))

  for (const a of order) {
    const mine = files.get(a.id) ?? []
    if (gone.has(a.id) || !mine.length || (mine.length < 3 && a.total_size < 2_000_000)) continue
    let others: number[] | null = null
    for (const f of [...mine].sort((x, y) => holders.get(x.k)!.size - holders.get(y.k)!.size)) {
      const h = holders.get(f.k)!
      others = others ? others.filter((id) => h.has(id)) : [...h].filter((id) => id !== a.id && !gone.has(id))
      if (!others.length) break
    }
    for (const id of others ?? []) {
      const b = rows.get(id)!, theirs = files.get(id)!
      const known = [knownCreator(a.creator), knownCreator(b.creator)]
      if (known[0] && known[1] && normalize(known[0]) !== normalize(known[1])) continue
      // Mostly the same content, or a piece that says which model it comes from.
      // Anything else is a figure that is also in a bundle: both stay.
      const whole = bare(b.name, b)
      const piece = whole.length >= 3 && [bare(a.name, a), bare(a.collection, a)].includes(whole)
      const enough = !piece ? 0.8 : known[0] && !known[1] ? 0.6 : 0
      if (mine.length < theirs.length * enough) continue
      const same = (() => {
        try {
          const theirContent = new Map<string, string[]>()
          return mine.every((f) => {
            if (!theirContent.has(f.k)) theirContent.set(f.k, theirs.filter((g) => g.k === f.k).slice(0, 12).map((g) => content(path.join(b.path, g.rel))))
            return theirContent.get(f.k)!.includes(content(path.join(a.path, f.rel)))
          })
        } catch { return false }
      })()
      await sleep()
      if (!same) continue
      const entry: Copy = { copy: a.path, of: b.path, meshes: mine.length, size: a.total_size }
      try {
        if (rank(a) > rank(b) && known[0] && !known[1]) {
          entry.note = await set(db, b, { name: a.name, creator: known[0], license: a.license ?? undefined, collection: a.collection ?? undefined })
          b.creator = known[0]
        }
        entry.to = setAside(db, a)
        gone.add(a.id)
      } catch (err) { entry.note = (err as Error).message }
      // The one that stays may have moved.
      b.path = (db.prepare("SELECT path FROM models WHERE id = ?").get(b.id) as { path: string }).path
      b.held = 0
      out.push(entry)
      break
    }
  }
  return out
}

/** Undoes a filing even when the organizer has moved the folder since. */
function undoFiling(db: Database.Database, mv: { id: number; model_id: number; from_path: string; to_path: string }) {
  const now = db.prepare("SELECT path FROM models WHERE id = ?").get(mv.model_id) as { path: string }
  if (existsSync(mv.from_path) && mv.from_path !== now.path) throw new Error("its former place is taken")
  if (now.path !== mv.to_path) {
    moveFolder(now.path, mv.to_path)
    db.prepare("UPDATE models SET path = ? WHERE id = ?").run(mv.to_path, mv.model_id)
    pruneEmpty(path.dirname(now.path), rootDir())
  }
  undoMove(mv.id)
  // Nobody said no: the robot may look again.
  db.prepare("DELETE FROM identify_jobs WHERE model_id = ?").run(mv.model_id)
  if (inLibrary(mv.from_path)) { scanOne(mv.from_path); return }
  const [, license, creator, collection] = path.relative(path.resolve(config.identifyPath), mv.from_path).split(path.sep)
  db.prepare("UPDATE models SET license = ?, creator = ?, collection = ? WHERE id = ?").run(license ?? null, knownCreator(creator) ?? UNKNOWN_CREATOR, collection ?? null, mv.model_id)
}

/** Brings back the copies of a report, last one first, and gives the ones that stayed their former name. */
function restore(db: Database.Database, copies: Copy[]): { restored: number; errors: string[] } {
  const errors: string[] = []
  let restored = 0
  for (const c of [...copies].reverse()) {
    if (!c.to) continue
    try {
      if (!existsSync(c.to)) throw new Error("no longer there")
      let back = c.copy
      for (let n = 2; existsSync(back); n++) back = `${c.copy} (${n})`
      moveFolder(c.to, back)
      db.prepare("UPDATE models SET path = ?, missing_since = NULL, organized_at = NULL WHERE path = ?").run(back, c.to)
      if (inLibrary(back)) scanOne(back)
      restored++
      const mv = db.prepare("SELECT id, model_id, from_path, to_path FROM identify_moves WHERE to_path = ? AND by = 'user' AND undone_at IS NULL ORDER BY id DESC").get(c.note ?? "") as { id: number; model_id: number; from_path: string; to_path: string } | undefined
      if (!mv) continue
      undoFiling(db, mv)
    } catch (err) { errors.push(`${c.copy}: ${(err as Error).message}`) }
  }
  return { restored, errors }
}

/** Undoes the identifications that took a sorting folder (“Uncategorized”) for a creator. */
export function undoFalseCreators(db: Database.Database): number {
  const wrong = (c?: string | null) => !!c && c !== UNKNOWN_CREATOR && !knownCreator(c)
  const rows = db.prepare(`SELECT v.id, v.model_id, v.from_path, v.to_path, m.creator, m.path FROM identify_moves v JOIN models m ON m.id = v.model_id
    WHERE v.undone_at IS NULL AND v.by = 'robot' AND m.missing_since IS NULL ORDER BY v.id DESC`).all() as Array<{ id: number; model_id: number; from_path: string; to_path: string; creator: string | null; path: string }>
  let n = 0
  for (const r of rows) {
    try {
      const web = readMeta(r.path)?.web
      if (!wrong(r.creator) && !(web?.by === "robot" && wrong(web.creator))) continue
      undoFiling(db, r)
      n++
    } catch (err) { console.warn(`[robot] ${r.path}: ${(err as Error).message}`) }
  }
  for (const m of db.prepare("SELECT id, path FROM models WHERE missing_since IS NULL AND held = 0 AND LOWER(creator) = 'uncategorized'").all() as Array<{ id: number; path: string }>) {
    try { scanOne(m.path) } catch (err) { console.warn(`[robot] ${m.path}: ${(err as Error).message}`) }
  }
  return n
}

/** Filings of 0.9.0 that one shared part or half a bundle was enough to decide. */
export function reviewFilings(db: Database.Database): number {
  if (db.prepare("SELECT 1 FROM scan_state WHERE key = 'filings_reviewed'").get()) return 0
  const rows = db.prepare(`SELECT v.id, v.model_id, v.from_path, v.to_path, v.name_before, m.path FROM identify_moves v JOIN models m ON m.id = v.model_id
    WHERE v.undone_at IS NULL AND v.by = 'robot' AND v.at >= '2026-12-27' AND m.missing_since IS NULL ORDER BY v.id DESC`).all() as Array<{ id: number; model_id: number; from_path: string; to_path: string; name_before: string | null; path: string }>
  let n = 0
  for (const r of rows) {
    try {
      const web = readMeta(r.path)?.web
      if (web?.by !== "robot" || web.source_url || stillStands(db, r)) continue
      undoFiling(db, r)
      n++
    } catch (err) { console.warn(`[robot] ${r.path}: ${(err as Error).message}`) }
  }
  db.prepare("INSERT INTO scan_state (key, value) VALUES ('filings_reviewed', datetime('now'))").run()
  return n
}

/** Back among the models to identify, under a clean name. */
function hold(db: Database.Database, m: Row, v: Values): string {
  if (m.held) throw new Error("already waiting")
  if (!config.identifyPath) throw new Error("no waiting folder")
  const license = v.license ?? m.license ?? "Original", name = v.name ?? cleanName(m.name, { license, creator: m.creator })
  const dir = path.join(path.resolve(config.identifyPath), folderName(m.category ?? "figures"), folderName(license), "Unknown Creator", folderName(v.collection ?? "Uncategorized"))
  let to = path.join(dir, folderName(name))
  for (let n = 2; existsSync(to); n++) to = path.join(dir, `${folderName(name)} (${n})`)
  const meta = readMeta(m.path) ?? { version: 1 as const, locks: {} }
  saveMeta(m.path, { ...meta, creator: UNKNOWN_CREATOR, license, web: { ...meta.web, name, creator: undefined, license, tags: meta.web?.tags ?? [], by: "user", at: new Date().toISOString().slice(0, 10) } })
  moveFolder(m.path, to)
  db.prepare("UPDATE models SET path = ?, held = 1, name = ?, creator = ?, license = ?, collection = ? WHERE id = ?").run(to, name, UNKNOWN_CREATOR, license, v.collection ?? "Uncategorized", m.id)
  db.prepare("DELETE FROM identify_jobs WHERE model_id = ?").run(m.id)
  pruneEmpty(path.dirname(m.path), rootDir())
  return to
}

const CONTENT = (f: { ext: string }) => MESH_EXTS.has(f.ext) || /^\.(zip|rar|7z)$/.test(f.ext)
const PART = /^((gambody )?(sources? )?(fdm|fff|sla|sls|dlp|resin)\b.*|.*\b(fdm|fff|sla|sls)|(un|pre-?)?support(s|ed)?|presupp\w*|\d+[.,-]?\d* ?(mm|cm|scale|th)?|1[-_.:]\d+.*|parts?\b.*|body|head|base|arms?|legs?|torso|weapons?|helmet|files|images|pictures?|renders?|split|cut|full|one piece|merged|v\d+)$/i
/** “Doom” with six figures in it: each folder becomes a model. Folders of parts are one model and stay. */
function unpack(db: Database.Database, m: Row): { made: string[]; to?: string } {
  // The only folder around everything is no level.
  for (;;) {
    const inside = readdirSync(m.path, { withFileTypes: true }).filter((e) => !e.name.startsWith("."))
    const dirs = inside.filter((e) => e.isDirectory() && listFiles(path.join(m.path, e.name)).some(CONTENT))
    if (dirs.length !== 1 || inside.some((e) => e.isFile() && CONTENT({ ext: path.extname(e.name).toLowerCase() }))) break
    const only = path.join(m.path, dirs[0]!.name)
    const next = readdirSync(only, { withFileTypes: true }).filter((e) => e.isDirectory() && listFiles(path.join(only, e.name)).some(CONTENT))
    if (next.length < 2 || next.some((e) => PART.test(e.name.trim()))) break
    for (const e of next) if (!existsSync(path.join(m.path, e.name))) renameSync(path.join(only, e.name), path.join(m.path, e.name))
  }
  const dirs = readdirSync(m.path, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && listFiles(path.join(m.path, e.name)).some(CONTENT))
  if (dirs.length < 2 || dirs.some((e) => PART.test(e.name.trim()))) return { made: [] }
  return { made: split(db, m, {}, true) }
}

/** Work somebody may want: never swept away, only reported. */
const WORK = (f: { ext: string }) => CONTENT(f) || /^\.(step|stp|iges|igs|f3d|f3z|blend|scad|3dm|fcstd|sldprt|skp|dxf|lys|lyt|lychee|chitubox|ctb|cbddlp|goo|pwm\w*|gcode|bgcode|ztl|zpr|fbx|dae|tar|gz|tgz)$/.test(f.ext)
const JUNK = /^(\.DS_Store|\._.*|Thumbs\.db|desktop\.ini)$/i

/**
 * Files and pictures of no model go to `_restes`, folders with nothing in them go.
 * No file is deleted. Whatever holds 3D work and has no model is only named in `loose`.
 */
function tidy(db: Database.Database, skip: string[]): { aside: string[]; indexed: string[]; loose: string[]; empty: number } {
  const aside: string[] = [], indexed: string[] = [], loose: string[] = []
  let empty = 0
  for (const root of [rootDir(), ...(config.identifyPath ? [path.resolve(config.identifyPath)] : [])]) {
    const away = (full: string) => {
      const wanted = path.join(path.dirname(rootDir()), "_restes", path.relative(root, full))
      let to = wanted
      for (let n = 2; existsSync(to); n++) to = `${wanted} (${n})`
      mkdirSync(path.dirname(to), { recursive: true })
      renameSync(full, to)
      aside.push(path.relative(root, full))
    }
    const known = new Set((db.prepare("SELECT path FROM models WHERE missing_since IS NULL").all() as Array<{ path: string }>).map((r) => r.path))
    for (const m of db.prepare("SELECT id, path FROM models WHERE missing_since IS NULL").all() as Array<{ id: number; path: string }>) {
      if (!m.path.startsWith(root + path.sep) || skip.includes(path.relative(root, m.path).split(path.sep)[0]!) || !existsSync(m.path) || listFiles(m.path).some(WORK)) continue
      hollow(db, m); known.delete(m.path); aside.push(path.relative(root, m.path))
    }
    const above = new Set<string>()
    for (const p of known) for (let d = path.dirname(p); d.startsWith(root + path.sep) && !above.has(d); d = path.dirname(d)) above.add(d)
    const walk = (dir: string, depth: number) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name)
        if (e.name.startsWith(".") || known.has(full) || (depth === 0 && (skip.includes(e.name) || !e.isDirectory()))) continue
        if (e.isFile()) {
          if (JUNK.test(e.name)) continue
          if (WORK({ ext: path.extname(e.name).toLowerCase() })) loose.push(path.relative(root, full))
          else away(full)
        } else if (e.isDirectory()) {
          const files = listFiles(full)
          if (above.has(full)) walk(full, depth + 1)
          else if (!files.some(WORK)) {
            if (holdsFiles(full)) away(full)
            else empty += removeEmpty(full)
          } else if (depth === 4 && root === rootDir() && files.some((f) => MESH_EXTS.has(f.ext))) { scanOne(full); indexed.push(path.relative(root, full)) }
          else if (depth < 4) walk(full, depth + 1)
          else loose.push(path.relative(root, full))
        }
      }
    }
    walk(root, 0)
  }
  return { aside, indexed, loose, empty }
}

/** A model with nothing to print left in it: its pictures go to `_restes`, or the empty folder goes. */
function hollow(db: Database.Database, m: { id: number; path: string }): string | null {
  if (!existsSync(m.path) || listFiles(m.path).some(WORK)) return null
  const root = m.path.startsWith(rootDir() + path.sep) ? rootDir() : path.resolve(config.identifyPath!)
  let to: string | null = null
  if (holdsFiles(m.path)) {
    const wanted = path.join(path.dirname(rootDir()), "_restes", path.relative(root, m.path))
    to = wanted
    for (let n = 2; existsSync(to); n++) to = `${wanted} (${n})`
    moveFolder(m.path, to)
  } else removeEmpty(m.path)
  db.prepare("UPDATE models SET missing_since = datetime('now') WHERE id = ?").run(m.id)
  pruneEmpty(path.dirname(m.path), root)
  return to
}

/** Any file at all, hidden sheets included, but not what the system leaves behind. */
const holdsFiles = (dir: string): boolean => readdirSync(dir, { withFileTypes: true })
  .some((e) => e.isDirectory() ? holdsFiles(path.join(dir, e.name)) : !JUNK.test(e.name))

/** Removes folders holding nothing but what the system leaves behind. rmdir refuses the others. */
function removeEmpty(dir: string): number {
  let n = 0
  for (const e of readdirSync(dir, { withFileTypes: true }))
    if (e.isDirectory()) n += removeEmpty(path.join(dir, e.name))
  const left = readdirSync(dir)
  if (!left.every((f) => JUNK.test(f))) return n
  for (const f of left) rmSync(path.join(dir, f), { force: true })
  rmdirSync(dir)
  return n + 1
}

export interface Figure { name: string; license: string; creator?: string; category?: string; collection?: string; files: Array<[string, string, string?]> }
/**
 * Figures scattered over several folders, as an archive in several parts leaves
 * them: each file is named, with its place in the figure. Everything is first put
 * together next to the library, then each figure takes its place, signed ones in
 * the library, the others among the models to identify. A file already in the
 * figure, byte for byte, goes to `_doublons`; the third value of a file says which
 * copy of the figure it belongs to, as two versions of one copy may share a part.
 * Can be run again after a stop.
 */
async function assemble(figures: Figure[], stage: string): Promise<{ placed: string[]; moved: number; copies: number; absent: number; refused: string[] }> {
  if (!config.identifyPath) throw new Error("no waiting folder")
  const print = path.dirname(rootDir()), waiting = path.resolve(config.identifyPath)
  const inside = (rel: string) => { const full = path.resolve(print, rel); if (!full.startsWith(print + path.sep)) throw new Error(`outside the library: ${rel}`); return full }
  const work = path.join(print, "_review", `assemble-${stage}`)
  const done = { placed: [] as string[], moved: 0, copies: 0, absent: 0, refused: [] as string[] }
  const put = (from: string, wanted: string) => {
    let to = wanted
    const ext = path.extname(wanted)
    for (let n = 2; existsSync(to); n++) to = `${wanted.slice(0, wanted.length - ext.length)} (${n})${ext}`
    mkdirSync(path.dirname(to), { recursive: true })
    renameSync(from, to)
    return to
  }
  for (const [i, f] of figures.entries()) {
    const home = path.join(work, String(i)), bySize = new Map<number, string[]>(), origin = new Map<string, string>()
    if (existsSync(home)) for (const x of listFiles(home)) bySize.set(x.size, [...(bySize.get(x.size) ?? []), path.join(home, x.rel)])
    for (const [from, rel, source] of f.files) {
      await sleep()
      try {
        // Accents are not always written the same way from one computer to another.
        const file = [from, from.normalize("NFC"), from.normalize("NFD")].map(inside).find((x) => existsSync(x)) ?? inside(from), wanted = path.resolve(home, rel)
        if (!wanted.startsWith(home + path.sep)) throw new Error("outside the figure")
        if (!existsSync(file)) { done.absent++; continue }
        const { size } = statSync(file), same = size ? (bySize.get(size) ?? []).filter((o) => origin.get(o) !== (source ?? path.dirname(file))) : [] // twins of one source are two parts
        if (same.length) { const h = content(file); if (same.some((o) => content(o) === h)) { put(file, path.join(print, "_doublons", from.replace(/^(\.\.\/)+/, ""))); done.copies++; continue } }
        const to = put(file, wanted)
        bySize.set(size, [...(bySize.get(size) ?? []), to])
        origin.set(to, source ?? path.dirname(file))
        done.moved++
      } catch (err) { done.refused.push(`${from}: ${(err as Error).message}`) }
    }
  }
  // All the sources have left: what remains where a figure goes is an old sheet or a photo.
  for (const [i, f] of figures.entries()) {
    const home = path.join(work, String(i))
    await sleep()
    try {
      if (!existsSync(home) || !listFiles(home).length) continue
      const creator = f.creator || "", category = f.category ?? "figures", collection = folderName(f.collection || "Uncategorized")
      const base = creator ? path.dirname(destination({ category, path: home }, { name: folderName(f.name), creator, license: f.license, collection }))
        : path.join(waiting, folderName(category), folderName(f.license), "Unknown Creator", collection)
      let to = path.join(base, folderName(f.name))
      for (let n = 2; existsSync(to); n++) {
        if (!listFiles(to).some(CONTENT)) { put(to, path.join(print, "_restes", path.relative(print, to))); break }
        to = path.join(base, `${folderName(f.name)} (Version ${n})`)
      }
      const name = path.basename(to) === folderName(f.name) ? f.name : path.basename(to)
      const meta = readMeta(home) ?? { version: 1 as const, locks: {} }
      saveMeta(home, { ...meta, license: f.license, creator: creator || UNKNOWN_CREATOR, web: { name, creator: creator || undefined, license: f.license, collection, by: "user", at: new Date().toISOString().slice(0, 10) } })
      moveFolder(home, to)
      handOver(to)
      done.placed.push(path.relative(print, to))
    } catch (err) { done.refused.push(`${f.name}: ${(err as Error).message}`) }
  }
  pruneEmpty(work, print)
  // The folders they came from: nothing to print is left in most of them.
  const db = getDb(), froms = figures.flatMap((f) => f.files.map(([from]) => path.resolve(print, from))).sort()
  for (const m of db.prepare("SELECT id, path FROM models WHERE missing_since IS NULL").all() as Array<{ id: number; path: string }>) {
    if (froms.some((x) => x.startsWith(m.path + path.sep))) hollow(db, m)
  }
  return done
}

/** Files nobody wants among the models, supported versions for one: beside the library, where they can be looked at. */
export async function takeOut(db: Database.Database, files: string[], to: string): Promise<{ moved: number; bytes: number; absent: string[]; refused: string[] }> {
  if (!/^_[\w -]+$/.test(to) || to === "_review") throw new Error("not a folder for it")
  const print = path.dirname(rootDir()), aside = path.join(print, to), r = { moved: 0, bytes: 0, absent: [] as string[], refused: [] as string[] }
  const roots = [rootDir(), ...(config.identifyPath ? [path.resolve(config.identifyPath)] : [])], wanted = new Map<string, string>()
  for (const f of files) {
    const file = [f, f.normalize("NFC"), f.normalize("NFD")].map((x) => path.resolve(print, x)).find((x) => existsSync(x) && statSync(x).isFile())
    if (!file) r.absent.push(f)
    else if (!roots.some((x) => file.startsWith(x + path.sep))) r.refused.push(`${f}: not in a model`)
    else wanted.set(file, f)
  }
  for (const m of db.prepare("SELECT id, path FROM models WHERE missing_since IS NULL").all() as Array<{ id: number; path: string }>) {
    const own = [...wanted.keys()].filter((f) => f.startsWith(m.path + path.sep))
    if (!own.length) continue
    await sleep()
    const gone = new Set(own)
    if (!listFiles(m.path).some((f) => MESH_EXTS.has(f.ext) && !gone.has(path.join(m.path, f.rel)))) r.refused.push(...own.map((f) => `${wanted.get(f)}: nothing else to print`))
    else {
      for (const file of own) {
        try {
          const { size } = statSync(file), goal = path.join(aside, path.relative(print, file)), ext = path.extname(goal)
          let place = goal
          for (let n = 2; existsSync(place); n++) place = `${goal.slice(0, goal.length - ext.length)} (${n})${ext}`
          mkdirSync(path.dirname(place), { recursive: true })
          renameSync(file, place)
          pruneEmpty(path.dirname(file), m.path)
          r.moved++
          r.bytes += size
        } catch (err) { r.refused.push(`${wanted.get(file)}: ${(err as Error).message}`) }
      }
      if (inLibrary(m.path)) stale.add(m.path)
      else reindex(db, m.id)
    }
    for (const f of own) wanted.delete(f)
  }
  r.refused.push(...[...wanted.values()].map((f) => `${f}: not in a model`))
  return r
}

/** Models whose files moved: read once, after the last of the operations that take from the same pack. */
const stale = new Set<string>()
export async function refresh() {
  for (const dir of stale) {
    stale.delete(dir)
    try { if (existsSync(dir)) scanOne(dir) } catch (err) { console.error(`[robot] ${dir}:`, (err as Error).message) }
    await sleep()
  }
}

/** Reports already read as finished. */
const closed = new Set<string>()
let running: Promise<number> | null = null
export const correcting = () => running !== null
export function applyCorrections(): Promise<number> {
  running ??= run().finally(() => { running = null })
  return running
}

async function run(): Promise<number> {
  const db = getDb()
  // In the library, or next to it when the share does not let you write there.
  const dirs = [rootDir(), path.dirname(rootDir())].map((d) => path.join(d, ".corrections")).filter((d) => existsSync(d))
  if (!dirs.length || scanning(db)) return 0
  let total = 0
  for (const full of dirs.flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".json") && !f.endsWith(".result.json")).sort().map((f) => path.join(d, f)))) {
    const file = path.basename(full), report = full.replace(/\.json$/, ".result.json")
    // Still being copied.
    if (Date.now() - statSync(full).mtimeMs < 3000) continue
    let past: { finished: boolean; results: unknown[] } | null = null
    if (existsSync(report)) {
      if (closed.has(report)) continue
      try { past = JSON.parse(readFileSync(report, "utf8")) } catch { /* written again */ }
      // Only reports made since files can be resumed say how to go on.
      if (past && (past.finished || !("resumable" in past))) { closed.add(report); continue }
    }
    // Stopped by a restart: goes on after the last operation that was written down.
    const results: unknown[] = past?.results ?? []
    const save = (finished: boolean) => { writeFileSync(`${report}.tmp`, JSON.stringify({ finished, resumable: true, results }, null, 1)); renameSync(`${report}.tmp`, report) }
    let items: Correction[]
    try { items = JSON.parse(readFileSync(full, "utf8")).items } catch (err) { results.push({ error: (err as Error).message }); save(true); continue }
    if (!Array.isArray(items)) items = []
    let saved = Date.now()
    save(false)
    for (const c of items.slice(results.length)) {
      say(db, { what: "corrections", done: results.length, total: items.length }, true)
      const r: Record<string, unknown> = { op: c.op, path: c.path }
      try {
        if (c.op !== "adopt" && c.op !== "aside") await refresh()
        if (c.op === "duplicates") r.copies = await setCopiesAside(db)
        else if (c.op === "assemble") { Object.assign(r, await assemble(c.figures ?? [], file.replace(/\.json$/, ""))); await scanLibrary() }
        else if (c.op === "scan") await scanLibrary()
        else if (c.op === "list") r.models = list(db, c.path ?? "")
        else if (c.op === "tidy") Object.assign(r, tidy(db, c.skip ?? []))
        else if (c.op === "aside") Object.assign(r, await takeOut(db, (c.files ?? []) as string[], c.to ?? ""))
        else if (c.op === "restore") {
          const past = JSON.parse(readFileSync(path.join(path.dirname(full), `${path.basename(c.path ?? "")}.result.json`), "utf8")).results as Array<{ op: string; copies?: Copy[] }>
          Object.assign(r, restore(db, past.flatMap((x) => x.copies ?? [])))
        }
        else if (c.op === "merge") r.to = merge(db, (c.paths ?? []).map((p) => locate(db, p)), { ...c, name: c.name ?? "" })
        else {
          const m = locate(db, c.path ?? "")
          if (c.op === "set") r.to = await set(db, m, c)
          else if (c.op === "unpack") Object.assign(r, unpack(db, m))
          else if (c.op === "hold") r.to = hold(db, m, c)
          else if (c.op === "adopt") Object.assign(r, await adopt(db, m, (c.files ?? []) as Array<[string, string]>))
          else if (c.op === "gather") {
            const source = locate(db, c.from ?? "")
            if (m.held || source.held) throw new Error("only for models of the library")
            Object.assign(r, { from: c.from, ...gather(db, m, source, c.sub) })
          }
          else if (c.op === "split") r.made = split(db, m, c.items)
          else throw new Error("unknown operation")
        }
        total++
      } catch (err) { r.error = (err as Error).message }
      results.push(r)
      if (Date.now() - saved > 5000) { save(false); saved = Date.now() }
      await sleep()
    }
    await refresh()
    save(true)
    quiet(db)
    console.log(`[robot] corrections ${file}: ${results.length} item(s), ${results.filter((r) => (r as { error?: string }).error).length} refused`)
  }
  return total
}

export async function correctionsLoop() {
  for (;;) {
    try { await applyCorrections() } catch (err) { console.error("[robot] corrections:", (err as Error).message) }
    await new Promise((r) => setTimeout(r, 10_000))
  }
}
