import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import type { Dirent } from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import { getDb } from "../shared/db"
import { indexModel, setTags, UNKNOWN_CREATOR } from "../shared/library"
import { parseMesh, PARSEABLE_MESH_EXTS } from "../shared/geometry"
import { config } from "./config"
import { writeMeta } from "./meta"
import { buildDictionary, extractFromFolderName, readInfoNfo } from "./licenses"
import { classifyType } from "./types"
import { recognizeVariant, ROOT_VARIANT } from "./variants"
import { detectCompleteness, countReferenceParts, MESH_EXTS } from "./completeness"
import { configuredLayout, fieldsFromPath, UNKNOWN_LICENSE } from "./layout"
import { readSheet, SHEET_FILE } from "./sheet"
import { suggestLicense } from "./ai"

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

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"])
const IGNORED = new Set([".meta3d.json", ".meta3d.json.tmp", SHEET_FILE, ".DS_Store", "Thumbs.db"])

function listFiles(root: string, dir = root): FileRow[] {
  const out: FileRow[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED.has(entry.name) || entry.name.startsWith("._")) continue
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

/** Keeps the API responsive while a scan runs in its process. */
const breathe = () => new Promise<void>((resolve) => setImmediate(resolve))

let running: Promise<ScanStats> | null = null

/** One scan at a time per process: a second call joins the running one. */
export function scanLibrary(): Promise<ScanStats> {
  running ??= scan().finally(() => { running = null })
  return running
}

async function scan(): Promise<ScanStats> {
  const started = Date.now()
  const db = getDb()
  const layout = configuredLayout()
  const observations = new Map<string, string>() // observed license → canonical form
  const noLicense: Array<{ path: string; name: string }> = [] // candidates for AI suggestion
  const seen = new Set<string>()
  const unreadable: string[] = []
  const metaFiles = new Set<string>()
  const depths = new Map<number, number>()
  let fileCount = 0

  const upsertModel = db.prepare(`
    INSERT INTO models (path, category, creator, collection, name, license, character_name, type, completeness,
                        nsfw, description, source_url, total_size, mesh_count, signature, added_at)
    VALUES (@path, @category, @creator, @collection, @name, @license, @character_name, @type, @completeness,
            @nsfw, @description, @source_url, @total_size, @mesh_count, @signature, datetime('now'))
    ON CONFLICT(path) DO UPDATE SET
      category = excluded.category, creator = excluded.creator, collection = excluded.collection, name = excluded.name,
      license = excluded.license, character_name = excluded.character_name, type = excluded.type,
      completeness = excluded.completeness, nsfw = excluded.nsfw, description = excluded.description,
      source_url = excluded.source_url, total_size = excluded.total_size, mesh_count = excluded.mesh_count,
      signature = excluded.signature, missing_since = NULL, updated_at = datetime('now')
  `)
  const getModelId = db.prepare("SELECT id FROM models WHERE path = ?")
  const listVariants = db.prepare("SELECT id, name FROM variants WHERE model_id = ?")
  const insertVariant = db.prepare("INSERT INTO variants (model_id, name, kind) VALUES (?, ?, ?)")
  const deleteVariant = db.prepare("DELETE FROM variants WHERE id = ?")
  const previousFiles = db.prepare("SELECT rel_path, size, bbox_json, volume_mm3, geometry_done FROM model_files WHERE model_id = ?")
  const deleteFiles = db.prepare("DELETE FROM model_files WHERE model_id = ?")
  const insertFile = db.prepare(
    `INSERT INTO model_files (model_id, variant_id, rel_path, ext, size, is_image, bbox_json, volume_mm3, geometry_done)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )

  function read(dir: string): Dirent[] | null {
    try {
      return readdirSync(dir, { withFileTypes: true })
    } catch (err) {
      console.warn(`[robot] ${dir} unreadable:`, (err as Error).message)
      unreadable.push(dir + path.sep)
      return null
    }
  }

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
    if (isSheetModel || isDepthModel) {
      try {
        scanModel(dir, segments, folders)
      } catch (err) {
        console.error(`[robot] ${dir}:`, (err as Error).message)
        unreadable.push(dir + path.sep) // one bad model never stops the scan
      }
      if (seen.size % 20 === 0) await breathe()
      return
    }
    if (segments.length >= 8) return // guard against runaway trees
    for (const e of folders) await walk(path.join(dir, e.name), [...segments, e.name])
  }

  function scanModel(modelDir: string, segments: string[], folders: Dirent[]) {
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
    const category = sheet?.category ?? folder.category
    const creator = sheet?.creator ?? folder.creator
    // Merged with the source of truth: a locked correction always wins.
    const meta = writeMeta(modelDir, {
      license: sheet?.license ?? nfo?.series ?? (folderLicense || fromName.license),
      character: sheet?.character ?? nfo?.character ?? fromName.character,
      creator: !creator || creator === "Unknown Creator" ? UNKNOWN_CREATOR : creator,
      type: sheet?.type ?? classifyType(category, folder.model),
      tags: sheet?.tags?.length ? sheet.tags : undefined,
    })
    if (meta.license) observations.set(meta.license.toLowerCase(), meta.license)
    else noLicense.push({ path: modelDir, name: folder.model })

    const variantNames = new Map<string, string>([[ROOT_VARIANT, "autre"]])
    for (const e of folders) variantNames.set(e.name, recognizeVariant(e.name)?.kind ?? "autre")

    db.transaction(() => {
      upsertModel.run({
        path: modelDir,
        category,
        creator: meta.creator ?? UNKNOWN_CREATOR,
        collection: sheet?.collection ?? folder.collection,
        name: sheet?.name ?? folder.model,
        license: meta.license ?? null,
        character_name: meta.character ?? null,
        type: meta.type ?? null,
        completeness: sheet?.completeness ?? detectCompleteness({ files, referenceParts }),
        nsfw: sheet?.nsfw ? 1 : 0,
        description: sheet?.description ?? null,
        source_url: sheet?.sourceUrl ?? null,
        total_size: files.reduce((sum, f) => sum + f.size, 0),
        mesh_count: files.filter((f) => MESH_EXTS.has(f.ext)).length,
        signature: meshSignature(files),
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
      type Previous = { rel_path: string; size: number; bbox_json: string | null; volume_mm3: number | null; geometry_done: number }
      const previous = new Map((previousFiles.all(id) as Previous[]).map((r) => [r.rel_path, r]))
      deleteFiles.run(id)
      for (const f of files) {
        const top = f.rel.includes(path.sep) ? f.rel.split(path.sep)[0]! : ROOT_VARIANT
        const old = previous.get(f.rel)
        const kept = old && old.size === f.size ? old : null
        insertFile.run(id, variantIds.get(top) ?? null, f.rel, f.ext, f.size, IMAGE_EXTS.has(f.ext) ? 1 : 0,
          kept?.bbox_json ?? null, kept?.volume_mm3 ?? null, kept?.bbox_json ? 1 : kept?.geometry_done ?? 0)
      }
      setTags(db, id, meta.tags ?? [])
      indexModel(db, id)
    })()

    seen.add(modelDir)
    depths.set(segments.length, (depths.get(segments.length) ?? 0) + 1)
    fileCount += files.length
  }

  const root = path.resolve(config.libraryPath)
  await walk(root, [])

  // An unmounted share looks like an empty library: never hide everything because of it.
  const known = db.prepare("SELECT id, path FROM models WHERE missing_since IS NULL").all() as Array<{ id: number; path: string }>
  if (seen.size === 0 && (known.length > 0 || unreadable.length > 0)) {
    throw new Error(`no model found in ${root} — share not mounted?`)
  }
  const hide = db.prepare("UPDATE models SET missing_since = datetime('now') WHERE id = ?")
  let missing = 0
  db.transaction(() => {
    for (const m of known) {
      if (seen.has(m.path) || unreadable.some((u) => (m.path + path.sep).startsWith(u))) continue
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
    state.run("last_full_scan", new Date().toISOString().slice(0, 19).replace("T", " "))
  })()

  buildDictionary(observations, config.appdata)
  await suggestLicenses(noLicense)

  return { models: seen.size, files: fileCount, missing, durationMs: Date.now() - started }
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

const MAX_MESH_SIZE = 500 * 1024 * 1024

/**
 * Reads the dimensions and volume of meshes not measured yet, for at most
 * `budgetMs`. Models of the print queue go first. Returns the number left.
 */
export async function computeGeometry(budgetMs: number): Promise<{ done: number; left: number }> {
  const db = getDb()
  const exts = [...PARSEABLE_MESH_EXTS]
  const pending = `f.geometry_done = 0 AND f.size > 0 AND f.size < ${MAX_MESH_SIZE} AND m.missing_since IS NULL
                   AND f.ext IN (${exts.map(() => "?").join(",")})`
  const next = db.prepare(
    `SELECT f.id, f.rel_path, f.ext, m.path FROM model_files f JOIN models m ON m.id = f.model_id
     WHERE ${pending} ORDER BY EXISTS (SELECT 1 FROM print_queue q WHERE q.model_id = m.id) DESC, f.id LIMIT 50`,
  )
  const save = db.prepare("UPDATE model_files SET bbox_json = ?, volume_mm3 = ?, geometry_done = 1 WHERE id = ?")
  const until = Date.now() + budgetMs
  let done = 0
  while (Date.now() < until) {
    const batch = next.all(...exts) as Array<{ id: number; rel_path: string; ext: string; path: string }>
    if (batch.length === 0) break
    for (const f of batch) {
      if (Date.now() >= until) break
      let bbox: string | null = null
      let volume: number | null = null
      try {
        const info = parseMesh(f.ext, readFileSync(path.join(f.path, f.rel_path)))
        if (info) {
          volume = Math.round(info.volumeMm3)
          bbox = JSON.stringify({ ...info, volumeMm3: volume })
        }
      } catch { /* unreadable mesh: marked done, retried when its size changes */ }
      save.run(bbox, volume, f.id)
      done++
      await breathe()
    }
  }
  const { n } = db.prepare(`SELECT COUNT(*) AS n FROM model_files f JOIN models m ON m.id = f.model_id WHERE ${pending}`).get(...exts) as { n: number }
  return { done, left: n }
}
