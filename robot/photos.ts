import { createHash } from "node:crypto"
import { existsSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import type Database from "better-sqlite3"
import sharp from "sharp"
import { getDb, getMode, getSetting, setSetting } from "../shared/db"
import { activity, quiet, say } from "../shared/chores"
import { STATES } from "../shared/library"
import { depicts, ensurePhotoJobs, STUDIOS, studioOf } from "../shared/photos"
import { ask, availableSources } from "./identify"
import { handOver } from "./owner"
import { scanOne } from "./inventory"
import { downloadImage, openPage, PICTURES } from "./sources"

/**
 * Looks for the photo of the models that only lack one: first on the page the
 * studio publishes for that very name, then in the picture search, where the
 * studio and every word of the name must be read. Nothing is replaced, and a
 * wrong photo is taken back from the page of the model.
 */
interface Row { id: number; path: string; name: string; creator: string }

export function nextPhoto(db: Database.Database, search: boolean, skip: Set<number>): Row | null {
  ensurePhotoJobs(db)
  const own = STUDIOS.map(() => "?").join(", ")
  const names = STUDIOS.map((s) => s.creator.toLowerCase())
  const rows = db.prepare(
    `SELECT m.id, m.path, m.name, m.creator FROM models m LEFT JOIN photo_jobs j ON j.model_id = m.id
     WHERE m.missing_since IS NULL AND m.held = 0 AND ${STATES.nophoto}
       AND (j.model_id IS NULL OR (j.status = 'none' AND j.checked_at < datetime('now', '-60 days')))
       ${search ? "" : `AND lower(m.creator) IN (${own})`}
     ORDER BY lower(m.creator) IN (${own}) DESC, COUNT(*) OVER (PARTITION BY m.creator) DESC, m.creator, m.id`,
  ).all(...(search ? [] : names), ...names) as Row[]
  return rows.find((r) => !skip.has(r.id)) ?? null
}

/** Large enough to be shown, and never the picture of another model: that one is a logo or a banner. */
async function usable(db: Database.Database, id: number, url: string | undefined): Promise<{ data: Buffer; ext: string; hash: string } | null> {
  const got = url ? await downloadImage(url).catch(() => null) : null
  if (!got) return null
  const { width = 0, height = 0 } = await sharp(got.data).metadata().catch(() => ({ width: 0, height: 0 }))
  if (Math.min(width, height) < 240 || width / height > 2.4 || height / width > 2.6) return null
  const hash = createHash("sha1").update(got.data).digest("hex")
  return db.prepare("SELECT 1 FROM photo_jobs WHERE hash = ? AND model_id != ?").get(hash, id) ? null : { ...got, hash }
}

export type PhotoResult = "found" | "none" | "later"
export async function findPhoto(m: Row, search: boolean): Promise<PhotoResult> {
  const db = getDb()
  ensurePhotoJobs(db)
  const save = db.prepare("INSERT OR REPLACE INTO photo_jobs (model_id, status, page, site, file, hash) VALUES (?, ?, ?, ?, ?, ?)")
  const keep = (photo: { data: Buffer; ext: string; hash: string }, page: string, site: string): PhotoResult => {
    const file = `cover_web${photo.ext}`, target = path.join(m.path, file)
    if (!existsSync(m.path)) return "later" // moved meanwhile
    if (existsSync(target)) return "none"
    writeFileSync(target, photo.data, { flag: "wx" })
    handOver(m.path, true)
    scanOne(m.path)
    save.run(m.id, "found", page, site, file, photo.hash)
    return "found"
  }

  const studio = studioOf(m.creator)
  for (const page of studio?.pages(m.name) ?? []) {
    let html: string | null
    try { html = await openPage(page, true) } catch { return "later" } // the best photo is there: worth waiting for
    const url = html && studio!.read(html, m.name)
    const photo = url && (await usable(db, m.id, url))
    if (photo) return keep(photo, page, studio!.site)
    await new Promise((r) => setTimeout(r, PAUSE))
  }

  if (!search) return "later"
  const found = await ask(PICTURES, `${m.name} ${m.creator}`).catch(() => null)
  if (!found) return "later"
  for (const c of found.filter((c) => depicts(c, m.name, m.creator)).slice(0, 4)) {
    const photo = (await usable(db, m.id, c.image)) ?? (await usable(db, m.id, c.thumb))
    if (photo) return keep(photo, c.url, c.site)
  }
  save.run(m.id, "none", null, null, null, null)
  return "none"
}

/** Once: until 0.13.1 a search could give the picture of a model with a longer name. What it found is looked for again, by the strict rule. */
export function lookAgain(db: Database.Database) {
  if (getSetting(db, "photos_again") === "2") return
  ensurePhotoJobs(db)
  const jobs = db.prepare("SELECT j.model_id, j.site, j.file, m.path, m.creator FROM photo_jobs j JOIN models m ON m.id = j.model_id WHERE j.status IN ('found', 'none')").all() as Array<{ model_id: number; site: string | null; file: string | null; path: string; creator: string }>
  for (const j of jobs) {
    const studio = studioOf(j.creator)
    if (studio && j.site === studio.site) continue
    if (j.file && path.basename(j.file) === j.file) { rmSync(path.join(j.path, j.file), { force: true }); if (existsSync(j.path)) scanOne(j.path) }
    db.prepare("DELETE FROM photo_jobs WHERE model_id = ?").run(j.model_id)
  }
  setSetting(db, "photos_again", "2")
}

const PAUSE = Number(process.env.ATELIER_PHOTO_PAUSE ?? 1500)
export async function photosLoop() {
  const later = new Map<number, number>()
  try { lookAgain(getDb()) } catch (err) { console.error("[robot] photos:", (err as Error).message) }
  for (;;) {
    let pause = 5 * 60_000
    try {
      const db = getDb()
      if (getMode(db, "identify") === "auto") {
        const search = availableSources(db).some((s) => s.id === PICTURES.id)
        const now = Date.now()
        for (const [id, at] of later) if (at < now) later.delete(id)
        const m = nextPhoto(db, search, new Set(later.keys()))
        const busy = activity(db)
        if (m) {
          pause = PAUSE
          if (!busy || busy.what === "photos") {
            const { done, left } = db.prepare(`SELECT (SELECT COUNT(*) FROM photo_jobs) AS done, (SELECT COUNT(*) FROM models m WHERE m.missing_since IS NULL AND m.held = 0 AND ${STATES.nophoto} AND NOT EXISTS (SELECT 1 FROM photo_jobs j WHERE j.model_id = m.id)) AS left`).get() as { done: number; left: number }
            say(db, { what: "photos", done, total: done + left })
          }
          try { if ((await findPhoto(m, search)) === "later") later.set(m.id, now + 3600_000) } catch (err) {
            console.error(`[robot] photo of ${m.name}:`, (err as Error).message)
            later.set(m.id, now + 24 * 3600_000)
          }
        } else if (busy?.what === "photos") quiet(db)
      }
    } catch (err) { console.error("[robot] photos:", (err as Error).message) }
    await new Promise((r) => setTimeout(r, pause))
  }
}
