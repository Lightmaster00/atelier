import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import type { Dirent } from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import { quiet, say } from "../shared/chores"
import { getDb } from "../shared/db"
import { PARSEABLE_MESH_EXTS } from "../shared/geometry"
import { indexModel, knownCreator, refreshCover, setTags, thumbKey, UNKNOWN_CREATOR } from "../shared/library"
import { config } from "./config"
import { isUp } from "../shared/assembly"
import type Database from "better-sqlite3"
import { readMeta, writeMeta } from "./meta"
import { buildDictionary, extractFromFolderName, readInfoNfo } from "./licenses"
import { classifyType } from "./types"
import { recognizeVariant, ROOT_VARIANT } from "./variants"
import { detectCompleteness, countReferenceParts, MESH_EXTS } from "./completeness"
import { configuredLayout, fieldsFromPath, UNKNOWN_LICENSE } from "./layout"
import type { LayoutField } from "./layout"
import { cleanTags, cleanUrl, readSheet, SHEET_FILE } from "./sheet"
import { suggestLicense } from "./ai"
import { cleanName, licenseSpellings } from "../shared/names"

/**
 * Inventory: finds model folders (a folder holding a `model.json`, or the
 * configured depth), records files, variants, type and completeness; derives
 * license / character / creator; writes the `.meta3d.json` and updates
 * the SQLite + FTS index. No hashing and no mesh reading here:
 * dimensions are filled in later by `computeGeometry`.
 */

export interface ScanStats {
  models: number
  files: number
  /** Models known before, whose folder is gone: hidden, not deleted. */
  missing: number
  durationMs: number
}

interface FileRow {
  rel: string // path relative to the model folder
  ext: string
  size: number
}

export const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"])
const IGNORED = new Set([".meta3d.json", ".meta3d.json.tmp", SHEET_FILE, ".DS_Store", "Thumbs.db"])

export function listFiles(root: string, dir = root): FileRow[] {
  const out: FileRow[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED.has(entry.name) || entry.name.startsWith("._") || (entry.isDirectory() && entry.name.startsWith("."))) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...listFiles(root, full))
    } else if (entry.isFile()) {
      let size = 0
      try {
        size = statSync(full).size
      } catch { /* gone in the meantime */ }
      out.push({ rel: path.relative(root, full), ext: path.extname(entry.name).toLowerCase(), size })
    }
  }
  return out
}

/** Same mesh sizes = probable duplicate. Sizes only: the library content is never read. */
export function meshSignature(files: Array<{ ext: string; size: number }>): string | null {
  const sizes = files.filter((f) => MESH_EXTS.has(f.ext) && f.size > 0).map((f) => f.size).sort((a, b) => a - b)
  if (sizes.length === 0 || sizes.reduce((a, b) => a + b, 0) < 100_000) return null
  return createHash("sha1").update(sizes.join(",")).digest("hex")
}

export const PICTURES = /^[\W\d_]*(renders?|images?|photos?|pictures?|media)\b|\brenders$/i

/** Keeps the API responsive while a scan runs in its process. */
const breathe = () => new Promise<void>((resolve) => setImmediate(resolve))

let running: Promise<ScanStats> | null = null

/** One scan at a time per process: a second call joins the running one. */
export function scanLibrary(): Promise<ScanStats> {
  running ??= scan().finally(() => { running = null; getDb().prepare("DELETE FROM scan_state WHERE key = 'scanning'").run(); quiet(getDb()) })
  return running
}

/** Reads one model folder into the database. */
function indexer(db: Database.Database, layout: LayoutField[], spellings: Map<string, string>) {
  const upsertModel = db.prepare(`
    INSERT INTO models (path, category, creator, collection, name, license, character_name, type, completeness,
                        nsfw, description, source_url, total_size, mesh_count, signature, up_manual, held, names_kept, added_at)
    VALUES (@path, @category, @creator, @collection, @name, @license, @character_name, @type, @completeness,
            @nsfw, @description, @source_url, @total_size, @mesh_count, @signature, @up_manual, @held, @names_kept, datetime('now'))
    ON CONFLICT(path) DO UPDATE SET
      category = excluded.category, creator = excluded.creator, collection = excluded.collection, name = excluded.name,
      license = excluded.license, character_name = excluded.character_name, type = excluded.type,
      completeness = excluded.completeness, nsfw = excluded.nsfw, description = excluded.description,
      source_url = excluded.source_url, total_size = excluded.total_size, mesh_count = excluded.mesh_count,
      up_manual = excluded.up_manual, held = excluded.held, names_kept = excluded.names_kept,
      render = CASE WHEN signature IS excluded.signature AND up_manual IS excluded.up_manual THEN render ELSE NULL END,
      signature = excluded.signature, missing_since = NULL, updated_at = datetime('now')
  `)
  const getModelId = db.prepare("SELECT id FROM models WHERE path = ?")
  const listVariants = db.prepare("SELECT id, name FROM variants WHERE model_id = ?")
  const insertVariant = db.prepare("INSERT INTO variants (model_id, name, kind) VALUES (?, ?, ?)")
  const deleteVariant = db.prepare("DELETE FROM variants WHERE id = ?")
  const previousFiles = db.prepare("SELECT rel_path, size, bbox_json, volume_mm3, geometry_done, preview, thumb FROM model_files WHERE model_id = ?")
  const deleteFiles = db.prepare("DELETE FROM model_files WHERE model_id = ?")
  const insertFile = db.prepare(
    `INSERT INTO model_files (model_id, variant_id, rel_path, ext, size, is_image, bbox_json, volume_mm3, geometry_done, preview, thumb)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )

  return function index(modelDir: string, segments: string[], folders: Dirent[], held: number): { id: number; license?: string; files: number } {
    const files = listFiles(modelDir)
    const folder = fieldsFromPath(segments, layout)
    const sheet = readSheet(modelDir)
    const nfo = readInfoNfo(modelDir)
    const fromName = extractFromFolderName(folder.model)
    let referenceParts: number | undefined
    if (nfo) {
      try {
        referenceParts = countReferenceParts(readFileSync(path.join(modelDir, "Info.nfo"), "utf8"))
      } catch { /* optional */ }
    }

    const folderLicense = folder.license === UNKNOWN_LICENSE ? "" : folder.license
    // Where it stands wins: a sheet written before the model was moved still names the old shelf.
    const category = folder.category || sheet?.category || ""
    // A sheet that does not know the creator says nothing against the folder.
    const creator = knownCreator(sheet?.creator) ?? knownCreator(folder.creator)
    // Merged with the source of truth: a locked correction always wins.
    const meta = writeMeta(modelDir, {
      license: sheet?.license ?? nfo?.series ?? (folderLicense || fromName.license),
      character: sheet?.character ?? nfo?.character ?? fromName.character,
      creator: creator ?? UNKNOWN_CREATOR,
      type: sheet?.type ?? classifyType(category, folder.model),
      tags: sheet?.tags?.length ? sheet.tags : undefined,
    })
    // Found on the internet: wins over the sheet and the folder, never over a locked value.
    const web = meta.web
    if (web) {
      if (!meta.locks.creator && knownCreator(web.creator)) meta.creator = web.creator
      if (!meta.locks.license && web.license) meta.license = web.license
      if (!meta.locks.tags && web.tags?.length) meta.tags = cleanTags([...(meta.tags ?? []), ...web.tags])
    }
    const license = meta.license && !meta.locks.license ? spellings.get(meta.license) ?? meta.license : meta.license
    const collection = web?.collection ?? sheet?.collection ?? folder.collection
    const rawName = sheet?.name ?? folder.model

    const variantNames = new Map<string, string>([[ROOT_VARIANT, "autre"]])
    for (const e of folders) variantNames.set(e.name, recognizeVariant(e.name)?.kind ?? "autre")

    db.transaction(() => {
      upsertModel.run({
        path: modelDir,
        category,
        creator: meta.creator ?? UNKNOWN_CREATOR,
        collection,
        // Models waiting to be identified keep their folder name: it is the only clue.
        name: web?.name ?? (held ? rawName : cleanName(rawName, { license, creator: meta.creator, collection })),
        license: license ?? null,
        character_name: meta.character ?? null,
        type: meta.type ?? null,
        completeness: sheet?.completeness ?? detectCompleteness({ files, referenceParts }),
        nsfw: sheet?.nsfw ? 1 : 0,
        description: web?.description ?? sheet?.description ?? null,
        source_url: cleanUrl(web?.source_url) ?? sheet?.sourceUrl ?? null,
        total_size: files.reduce((sum, f) => sum + f.size, 0),
        mesh_count: files.filter((f) => MESH_EXTS.has(f.ext)).length,
        signature: meshSignature(files),
        held,
        up_manual: meta.locks.up && isUp(meta.up) ? meta.up : null,
        names_kept: meta.locks.files ? 1 : 0,
      })
      const { id } = getModelId.get(modelDir) as { id: number }

      // Variants keep their id between scans: the print queue and the history point to them.
      const variantIds = new Map<string, number>()
      for (const v of listVariants.all(id) as Array<{ id: number; name: string }>) {
        if (variantNames.has(v.name) && !variantIds.has(v.name)) variantIds.set(v.name, v.id)
        else deleteVariant.run(v.id)
      }
      for (const [name, kind] of variantNames) {
        if (!variantIds.has(name)) variantIds.set(name, Number(insertVariant.run(id, name, kind).lastInsertRowid))
      }

      // Known dimensions are kept as long as the file size has not changed.
      type Previous = { rel_path: string; size: number; bbox_json: string | null; volume_mm3: number | null; geometry_done: number; preview: string | null; thumb: string | null }
      const previous = new Map((previousFiles.all(id) as Previous[]).map((r) => [r.rel_path, r]))
      deleteFiles.run(id)
      for (const f of files) {
        const top = f.rel.includes(path.sep) ? f.rel.split(path.sep)[0]! : ROOT_VARIANT
        const old = previous.get(f.rel)
        const kept = old && old.size === f.size ? old : null
        insertFile.run(id, variantIds.get(top) ?? null, f.rel, f.ext, f.size, IMAGE_EXTS.has(f.ext) ? 1 : 0,
          kept?.bbox_json ?? null, kept?.volume_mm3 ?? null, kept?.geometry_done ?? (PARSEABLE_MESH_EXTS.has(f.ext) && f.size > 0 ? 0 : 1), kept?.preview ?? null,
          IMAGE_EXTS.has(f.ext) ? kept?.thumb ?? thumbKey(path.join(modelDir, f.rel), f.size) : null)
      }
      refreshCover(db, id)
      setTags(db, id, meta.tags ?? [])
      indexModel(db, id)
    })()

    return { id: (getModelId.get(modelDir) as { id: number }).id, license: meta.license, files: files.length }
  }
}

/** Indexes one model of the library, without a full pass. */
export function scanOne(modelDir: string): number {
  const db = getDb()
  const segments = path.relative(path.resolve(config.libraryPath), modelDir).split(path.sep)
  if (segments[0] === ".." || !segments[0]) throw new Error("outside the library")
  const folders = readdirSync(modelDir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith("."))
  return indexer(db, configuredLayout(), readSpellings(db))(modelDir, segments, folders, 0).id
}

async function scan(): Promise<ScanStats> {
  const started = Date.now()
  const db = getDb()
  const { since } = db.prepare("SELECT datetime('now', '+1 second') AS since").get() as { since: string }
  const layout = configuredLayout()
  const observations = new Map<string, string>() // observed license → canonical form
  const noLicense: Array<{ path: string; name: string }> = [] // candidates for AI suggestion
  const seen = new Set<string>()
  const unreadable: string[] = []
  const metaFiles = new Set<string>()
  const depths = new Map<number, number>()
  let fileCount = 0

  const spellings = readSpellings(db)
  const index = indexer(db, layout, spellings)

  function read(dir: string): Dirent[] | null {
    try {
      return readdirSync(dir, { withFileTypes: true })
    } catch (err) {
      console.warn(`[robot] ${dir} unreadable:`, (err as Error).message)
      unreadable.push(dir + path.sep)
      return null
    }
  }

  // The organizer, maybe in the other process, waits for the end of the scan.
  const beat = db.prepare("INSERT INTO scan_state (key, value) VALUES ('scanning', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
  beat.run(String(Date.now()))

  const before = (db.prepare("SELECT COUNT(*) AS n FROM models WHERE missing_since IS NULL").get() as { n: number }).n
  let held = 0 // 1 while reading the folder of models to identify

  async function walk(dir: string, segments: string[]) {
    const entries = read(dir)
    if (!entries) return
    if (entries.some((e) => e.name === ".meta3d.json")) metaFiles.add(dir)

    const isSheetModel = segments.length > 0 && entries.some((e) => e.isFile() && e.name === SHEET_FILE)
    const folders = entries.filter((e) => e.isDirectory() && !e.name.startsWith("."))
    // At the configured depth, a folder is a model — unless it groups folders that have their own sheet.
    const isDepthModel =
      segments.length === layout.length &&
      !folders.some((e) => existsSync(path.join(dir, e.name, SHEET_FILE)))
    // “Renders”, “Images”: the pictures that came with a pack, not a model.
    if ((isSheetModel || isDepthModel) && PICTURES.test(segments.at(-1)!) && !listFiles(dir).some((f) => MESH_EXTS.has(f.ext))) return
    if (isSheetModel || isDepthModel) {
      try {
        const found = index(dir, segments, folders, held)
        if (found.license) observations.set(found.license.toLowerCase(), found.license)
        else noLicense.push({ path: dir, name: segments.at(-1)! })
        seen.add(dir)
        if (!held) depths.set(segments.length, (depths.get(segments.length) ?? 0) + 1)
        fileCount += found.files
      } catch (err) {
        console.error(`[robot] ${dir}:`, (err as Error).message)
        unreadable.push(dir + path.sep) // one bad model never stops the scan
      }
      if (seen.size % 20 === 0) {
        beat.run(String(Date.now()))
        say(db, { what: "scan", done: seen.size, total: Math.max(before, seen.size) })
        await breathe()
      }
      return
    }
    if (segments.length >= 8) return // guard against runaway trees
    for (const e of folders) await walk(path.join(dir, e.name), [...segments, e.name])
  }

  const root = path.resolve(config.libraryPath)
  await walk(root, [])
  const inLibrary = seen.size
  const waiting = config.identifyPath && path.resolve(config.identifyPath)
  if (waiting && existsSync(waiting) && !`${waiting}${path.sep}`.startsWith(root + path.sep)) {
    held = 1
    await walk(waiting, [])
  }

  // An unmounted share looks like an empty library: never hide everything because of it.
  const known = db.prepare("SELECT id, path, held, updated_at FROM models WHERE missing_since IS NULL").all() as Array<{ id: number; path: string; held: number; updated_at: string }>
  if (inLibrary === 0 && (known.some((m) => !m.held) || unreadable.length > 0)) {
    throw new Error(`no model found in ${root} — share not mounted?`)
  }
  const hide = db.prepare("UPDATE models SET missing_since = datetime('now') WHERE id = ?")
  let missing = 0
  db.transaction(() => {
    for (const m of known) {
      // Moved while the scan was running: still there under its new path.
      if (seen.has(m.path) || m.updated_at >= since || unreadable.some((u) => (m.path + path.sep).startsWith(u))) continue
      hide.run(m.id)
      missing++
    }

    // Orphan `.meta3d.json`: left behind outside of any model. Cleanup only on explicit request.
    db.prepare("DELETE FROM meta_orphans").run()
    const orphan = db.prepare("INSERT OR IGNORE INTO meta_orphans (path) VALUES (?)")
    for (const dir of metaFiles) if (!seen.has(dir)) orphan.run(path.join(dir, ".meta3d.json"))

    const state = db.prepare("INSERT INTO scan_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    const main = [...depths].sort((a, b) => b[1] - a[1])[0]
    if (main) state.run("model_depth", String(main[0]))
    mergeSpellings(db, spellings)
    state.run("last_full_scan", new Date().toISOString().slice(0, 19).replace("T", " "))
  })()

  buildDictionary(observations, config.appdata)
  await suggestLicenses(noLicense)

  return { models: seen.size, files: fileCount, missing, durationMs: Date.now() - started }
}

const readSpellings = (db: Database.Database) => {
  const row = db.prepare("SELECT value FROM scan_state WHERE key = 'license_spellings'").get() as { value: string } | undefined
  return new Map<string, string>(row ? JSON.parse(row.value) : [])
}
/** “OPM” and “One Punch Man” are one license. A license typed by hand is left alone. */
function mergeSpellings(db: Database.Database, before: Map<string, string>) {
  const counts = db.prepare("SELECT license, COUNT(*) AS n FROM models WHERE license > '' AND missing_since IS NULL GROUP BY license").all() as Array<{ license: string; n: number }>
  const now = licenseSpellings(counts)
  const rows = db.prepare("SELECT id, path FROM models WHERE license = ? AND missing_since IS NULL")
  for (const [from, to] of now) {
    for (const m of rows.all(from) as Array<{ id: number; path: string }>) {
      if (readMeta(m.path)?.locks.license) continue
      db.prepare("UPDATE models SET license = ? WHERE id = ?").run(to, m.id)
      indexModel(db, m.id)
    }
  }
  const all = new Map([...[...before].map(([from, to]) => [from, now.get(to) ?? to] as const), ...now])
  db.prepare("INSERT INTO scan_state (key, value) VALUES ('license_spellings', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify([...all].filter(([a, b]) => a !== b)))
}

/** Last resort: AI suggestion (optional Ollama), capped per pass. */
async function suggestLicenses(candidates: Array<{ path: string; name: string }>) {
  if (!config.ollamaUrl || candidates.length === 0) return
  const db = getDb()
  const apply = db.prepare("UPDATE models SET license = ?, verify_state = 'ok', verify_suggestion = NULL WHERE path = ?")
  const toVerify = db.prepare("UPDATE models SET verify_state = 'a_verifier', verify_suggestion = ? WHERE path = ?")
  let suggested = 0
  for (const item of candidates.slice(0, config.aiMaxPerScan)) {
    const sug = await suggestLicense(item.name)
    if (!sug || sug.score <= 0) continue
    suggested++
    if (sug.score >= config.aiThreshold) {
      // High enough confidence: license applied (not locked, the robot may re-evaluate it).
      writeMeta(item.path, { license: sug.license })
      apply.run(sug.license, item.path)
      const row = db.prepare("SELECT id FROM models WHERE path = ?").get(item.path) as { id: number }
      indexModel(db, row.id)
    } else {
      // Below threshold: “To verify” queue, license stays empty until a human decides.
      writeMeta(item.path, { license_suggestion: sug.license })
      toVerify.run(`${sug.license} (${Math.round(sug.score * 100)} %)`, item.path)
    }
  }
  if (suggested > 0) console.log(`[robot] AI: ${suggested} license suggestion(s)`)
}
