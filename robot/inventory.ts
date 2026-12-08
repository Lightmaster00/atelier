import { readdirSync, statSync } from "node:fs"
import path from "node:path"
import { getDb } from "../server/utils/db"
import { config } from "./config"
import { readMeta, writeMeta } from "./meta"
import { buildDictionary, extractFromFolderName, readInfoNfo } from "./licenses"

/**
 * Inventaire : liste les dossiers de modèle (profondeur configurable,
 * défaut 4), relève leurs fichiers, déduit licence / personnage / créateur,
 * écrit le `.meta3d.json` et met à jour l'index SQLite + FTS.
 *
 * Aucun hachage de fichier dans la bibliothèque (voir conception).
 */

export interface ScanStats {
  models: number
  files: number
  durationMs: number
}

function listFilesRecursive(dir: string, base = dir): Array<{ rel: string; ext: string; size: number }> {
  const out: Array<{ rel: string; ext: string; size: number }> = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".meta3d.json") continue // jamais listé comme fichier modèle
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(full, base))
    } else if (entry.isFile()) {
      let size = 0
      try {
        size = statSync(full).size
      } catch { /* fichier disparu entre-temps */ }
      out.push({ rel: path.relative(base, full), ext: path.extname(entry.name).toLowerCase(), size })
    }
  }
  return out
}

export async function scanLibrary(): Promise<ScanStats> {
  const started = Date.now()
  const db = getDb()
  const observations = new Map<string, string>() // alias → licence
  let modelCount = 0
  let fileCount = 0

  const upsertModel = db.prepare(`
    INSERT INTO models (path, category, creator, collection, name, license, character_name)
    VALUES (@path, @category, @creator, @collection, @name, @license, @character_name)
    ON CONFLICT(path) DO UPDATE SET
      license = excluded.license,
      character_name = excluded.character_name,
      updated_at = datetime('now')
  `)
  const deleteFiles = db.prepare("DELETE FROM model_files WHERE model_id = ?")
  const insertFile = db.prepare(
    "INSERT INTO model_files (model_id, rel_path, ext, size) VALUES (?, ?, ?, ?)",
  )
  const deleteFts = db.prepare("DELETE FROM models_fts WHERE model_id = ?")
  const insertFts = db.prepare(
    "INSERT INTO models_fts (model_id, title, license, character_name) VALUES (?, ?, ?, ?)",
  )
  const getModelId = db.prepare("SELECT id FROM models WHERE path = ?")

  // Dossiers de modèle = segments == modelDepth depuis la racine.
  function walk(dir: string, segments: string[]) {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch (err) {
      console.warn(`[robot] ${dir} illisible :`, (err as Error).message)
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const full = path.join(dir, entry.name)
      const segs = [...segments, entry.name]
      if (segs.length === config.modelDepth) {
        scanModel(full, segs)
      } else {
        walk(full, segs)
      }
    }
  }

  function scanModel(modelDir: string, segments: string[]) {
    modelCount++
    const [category, creator, collection, name] = segments

    // Licence / personnage : Info.nfo d'abord, puis nom entre parenthèses.
    let license: string | undefined
    let character: string | undefined
    const nfo = readInfoNfo(modelDir)
    if (nfo?.series) {
      license = nfo.series
      character = nfo.character
    } else {
      const fromName = extractFromFolderName(name)
      license = fromName.license
      character = fromName.character
    }
    if (license) observations.set(license.toLowerCase(), license)

    // Source de vérité : .meta3d.json (champs verrouillés préservés).
    const existing = readMeta(modelDir)
    writeMeta(modelDir, {
      license: existing?.locks["license"] ? undefined : license ?? existing?.license,
      character: existing?.locks["character"] ? undefined : character ?? existing?.character,
      creator: existing?.locks["creator"] ? undefined : creator === "Unknown Creator" ? "Inconnu" : creator,
    })

    const files = listFilesRecursive(modelDir)
    fileCount += files.length

    const tx = db.transaction(() => {
      upsertModel.run({
        path: modelDir,
        category,
        creator: creator === "Unknown Creator" ? "Inconnu" : creator,
        collection,
        name,
        license: license ?? null,
        character_name: character ?? null,
      })
      const { id } = getModelId.get(modelDir) as { id: number }
      deleteFiles.run(id)
      for (const f of files) insertFile.run(id, f.rel, f.ext, f.size)
      deleteFts.run(id)
      insertFts.run(id, name, license ?? "", character ?? "")
    })
    tx()
  }

  walk(config.libraryPath, [])
  const aliasCount = buildDictionary(observations, config.appdata)

  db.prepare(
    "INSERT INTO scan_state (key, value) VALUES ('last_full_scan', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run()

  return { models: modelCount, files: fileCount, durationMs: Date.now() - started }
}