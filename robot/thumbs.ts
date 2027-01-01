import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs"
import path from "node:path"
import sharp from "sharp"
import { getDb } from "../shared/db"
import { refreshCover } from "../shared/library"
import { config } from "./config"

/**
 * Small copies of the photos, in appdata. A library page shows sixty pictures:
 * read from the originals, that is hundreds of megabytes off a hard disk.
 */
export const THUMB = /^[0-9a-f]{40}(-l)?$/
const thumbDir = () => path.join(path.resolve(config.appdata), "thumbs")
export const thumbPath = (name: string) => path.join(thumbDir(), name.slice(0, 2), `${name}.webp`)
const exists = (file: string) => !!statSync(file, { throwIfNoEntry: false })

sharp.cache(false)
sharp.concurrency(1)

const running = new Map<string, Promise<string | null>>()
const unreadable = new Set<string>()
let active = 0
const line: Array<() => void> = []
/** Few at a time: a hard disk reads one thing at once. The last one asked is what is on screen: it goes first. */
async function turn<T>(job: () => Promise<T>): Promise<T> {
  if (active >= 3) await new Promise<void>((go) => line.push(go))
  else active++
  try {
    return await job()
  } finally {
    const next = line.pop()
    if (next) next()
    else active--
  }
}

/** File of a thumbnail, made when missing; null when there is no such picture or it cannot be read. */
export async function ensureThumb(name: string): Promise<string | null> {
  if (!THUMB.test(name) || unreadable.has(name)) return null
  const file = thumbPath(name)
  if (exists(file)) return file
  const job = running.get(name) ?? turn(() => make(name, file)).finally(() => running.delete(name))
  running.set(name, job)
  return job
}

async function make(name: string, file: string): Promise<string | null> {
  const source = getDb().prepare("SELECT f.rel_path, m.path FROM model_files f JOIN models m ON m.id = f.model_id WHERE f.thumb = ? AND m.missing_since IS NULL LIMIT 1").get(name.slice(0, 40)) as { rel_path: string; path: string } | undefined
  if (!source) return null
  const original = path.join(source.path, source.rel_path)
  const width = name.endsWith("-l") ? 1400 : 480
  const tmp = `${file}.${process.pid}.tmp`
  try {
    mkdirSync(path.dirname(file), { recursive: true })
    await sharp(original, { failOn: "none", limitInputPixels: 400_000_000 }).rotate()
      .resize({ width, height: width * 2, fit: "inside", withoutEnlargement: true }).webp({ quality: 76, effort: 3 }).toFile(tmp)
    renameSync(tmp, file)
    return file
  } catch (err) {
    rmSync(tmp, { force: true })
    // A file moved meanwhile is asked again; a broken picture is not.
    if (exists(original)) {
      unreadable.add(name)
      console.warn(`[thumbs] ${original}: ${(err as Error).message}`)
    }
    return null
  }
}

const ready = new Set<string>()
/** Prepares the covers in advance, for at most `budgetMs`. */
export async function makeCovers(budgetMs: number): Promise<{ done: number; left: number }> {
  const covers = (getDb().prepare("SELECT cover FROM models WHERE cover IS NOT NULL AND missing_since IS NULL ORDER BY added_at DESC, id").all() as Array<{ cover: string }>).map((r) => r.cover)
  const until = Date.now() + budgetMs
  let done = 0, seen = 0
  for (const key of covers) {
    seen++
    if (ready.has(key)) continue
    if (!exists(thumbPath(key))) {
      if (Date.now() > until) return { done, left: covers.length - seen + 1 }
      if (await ensureThumb(key)) done++
    }
    ready.add(key)
  }
  return { done, left: 0 }
}

/** Width and height of a picture, as shown. Zero when it cannot be read: it is never a cover then. */
async function sizeOf(file: string): Promise<{ w: number; h: number }> {
  try {
    const { width = 0, height = 0, orientation = 1 } = await sharp(file, { failOn: "none", limitInputPixels: 400_000_000 }).metadata()
    return orientation >= 5 ? { w: height, h: width } : { w: width, h: height }
  } catch { return { w: 0, h: 0 } }
}
interface Unmeasured { thumb: string; model_id: number; rel_path: string; path: string }
async function measure(rows: Unmeasured[]) {
  const db = getDb()
  const sizes = await Promise.all(rows.map((r) => turn(() => sizeOf(path.join(r.path, r.rel_path)))))
  const put = db.prepare("INSERT OR REPLACE INTO picture_sizes (thumb, w, h) VALUES (?, ?, ?)")
  db.transaction(() => {
    // A folder out of reach for a moment says nothing of its pictures.
    rows.forEach((r, i) => { if (sizes[i]!.w || exists(path.join(r.path, r.rel_path))) put.run(r.thumb, sizes[i]!.w, sizes[i]!.h) })
    for (const id of new Set(rows.map((r) => r.model_id))) refreshCover(db, id)
  })()
}
const UNMEASURED = `SELECT f.thumb, f.model_id, f.rel_path, m.path FROM model_files f JOIN models m ON m.id = f.model_id LEFT JOIN picture_sizes s ON s.thumb = f.thumb
  WHERE f.is_image = 1 AND f.size > 0 AND f.thumb IS NOT NULL AND s.thumb IS NULL AND m.missing_since IS NULL`
/** Measures the pictures of the library, in slices, and picks the best cover of each model again. */
export async function measurePictures(budgetMs: number): Promise<{ done: number; more: boolean }> {
  const until = Date.now() + budgetMs
  let done = 0
  for (;;) {
    const rows = getDb().prepare(`${UNMEASURED} ORDER BY m.held, f.model_id, f.id LIMIT 60`).all() as Unmeasured[]
    if (!rows.length) return { done, more: false }
    const before = done
    await measure(rows)
    done += rows.length
    if (rows.length < 60 || Date.now() > until || before === done) return { done, more: rows.length === 60 }
  }
}
/** The same at once, for the few models a page is about to show. */
export async function measureModels(ids: number[], each = 6) {
  const first = getDb().prepare(`${UNMEASURED} AND f.model_id = ? ORDER BY instr(f.rel_path, '/') > 0, f.rel_path LIMIT ?`)
  const rows = ids.flatMap((id) => first.all(id, each) as Unmeasured[])
  if (rows.length) await measure(rows)
}

/** Removes the thumbnails of pictures that are gone. */
export function pruneThumbs(): number {
  const used = new Set((getDb().prepare("SELECT thumb AS k FROM model_files WHERE thumb IS NOT NULL").all() as Array<{ k: string }>).map((r) => r.k))
  let removed = 0
  if (!exists(thumbDir())) return 0
  for (const shard of readdirSync(thumbDir())) for (const file of readdirSync(path.join(thumbDir(), shard))) {
    if (used.has(file.slice(0, 40))) continue
    rmSync(path.join(thumbDir(), shard, file), { force: true })
    removed++
  }
  return removed
}
