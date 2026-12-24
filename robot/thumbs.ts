import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs"
import path from "node:path"
import sharp from "sharp"
import { getDb } from "../shared/db"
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
