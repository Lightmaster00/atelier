import { readdirSync, statSync, readFileSync } from "node:fs"
import path from "node:path"
import { getDb } from "../shared/db"
import { parseMesh, PARSEABLE_MESH_EXTS } from "../shared/geometry"
import { config } from "./config"
import { readMeta, writeMeta } from "./meta"
import { buildDictionary, extractFromFolderName, readInfoNfo } from "./licenses"
import { classifyType } from "./types"
import { recognizeVariant, ROOT_VARIANT } from "./variants"
import { detectCompleteness, countReferenceParts } from "./completeness"
import { suggestLicense } from "./ai"

/**
 * Inventaire : liste les dossiers de modèle (profondeur configurable,
 * défaut 4), relève fichiers, variantes, type et complétude ; déduit
 * licence / personnage / créateur ; écrit le `.meta3d.json` et met à jour
 * l'index SQLite + FTS. Aucun hachage dans la bibliothèque.
 */

export interface ScanStats {
  models: number
  files: number
  durationMs: number
}

interface FileRow {
  rel: string // chemin relatif au dossier modèle, avec / comme séparateur
  abs: string
  ext: string
  size: number
}

function listFiles(dir: string): FileRow[] {
  const out: FileRow[] = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch (err) {
    console.warn(`[robot] ${dir} illisible :`, (err as Error).message)
    return out
  }
  for (const entry of entries) {
    if (entry.name === ".meta3d.json") continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...listFiles(full))
    } else if (entry.isFile()) {
      let size = 0
      try {
        size = statSync(full).size
      } catch { /* disparu entre-temps */ }
      out.push({ rel: path.relative(dir, full), abs: full, ext: path.extname(entry.name).toLowerCase(), size })
    }
  }
  return out
}

/**
 * Réconciliation des `.meta3d.json` orphelins : si un dossier a été déplacé
 * ou supprimé à la main, son JSON caché traîne. On les recense ; le
 * nettoyage se fait sur demande explicite (jamais automatique).
 */
function reconcileOrphans(knownModelPaths: Set<string>) {
  const db = getDb()
  const upsert = db.prepare("INSERT INTO meta_orphans (path) VALUES (?) ON CONFLICT(path) DO NOTHING")
  const deleteRow = db.prepare("DELETE FROM meta_orphans WHERE path = ?")

  function walk(dir: string) {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) walk(full)
      else if (e.name === ".meta3d.json") {
        const parent = path.resolve(path.dirname(full))
        if (!knownModelPaths.has(parent)) upsert.run(full)
        else deleteRow.run(full) // le dossier est de nouveau un modèle : plus orphelin
      }
    }
  }
  walk(config.libraryPath)

  // Nettoyage du registre : JSON supprimés entre-temps.
  for (const row of db.prepare("SELECT id, path FROM meta_orphans").all() as Array<{ id: number; path: string }>) {
    if (!existsSync(row.path)) deleteRow.run(row.path)
  }
}

export async function scanLibrary(): Promise<ScanStats> {
  const started = Date.now()
  const db = getDb()
  const observations = new Map<string, string>() // licence observée → forme canonique
  const noLicense: Array<{ path: string; name: string }> = [] // candidats à la suggestion IA
  const knownModelPaths = new Set<string>()
  let modelCount = 0
  let fileCount = 0

  const upsertModel = db.prepare(`
    INSERT INTO models (path, category, creator, collection, name, license, character_name, type, completeness)
    VALUES (@path, @category, @creator, @collection, @name, @license, @character_name, @type, @completeness)
    ON CONFLICT(path) DO UPDATE SET
      license = excluded.license,
      character_name = excluded.character_name,
      type = CASE WHEN models.manual_status IS NULL THEN excluded.type ELSE models.type END,
      completeness = excluded.completeness,
      updated_at = datetime('now')
  `)
  const getModelId = db.prepare("SELECT id FROM models WHERE path = ?")
  const deleteVariants = db.prepare("DELETE FROM variants WHERE model_id = ?")
  const insertVariant = db.prepare("INSERT INTO variants (model_id, name, kind) VALUES (?, ?, ?)")
  const getVariantId = db.prepare("SELECT id FROM variants WHERE model_id = ? AND name = ?")
  const deleteFiles = db.prepare("DELETE FROM model_files WHERE model_id = ?")
  const insertFile = db.prepare(
    "INSERT INTO model_files (model_id, variant_id, rel_path, ext, size, is_image, bbox_json, volume_mm3) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
  const existingFiles = db.prepare("SELECT rel_path, size, bbox_json FROM model_files WHERE model_id = ?")
  const deleteFts = db.prepare("DELETE FROM models_fts WHERE model_id = ?")
  const insertFts = db.prepare(
    "INSERT INTO models_fts (model_id, title, license, character_name) VALUES (?, ?, ?, ?)",
  )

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
      if (segs.length === config.modelDepth) scanModel(full, segs)
      else walk(full, segs)
    }
  }

  function scanModel(modelDir: string, segments: string[]) {
    modelCount++
    knownModelPaths.add(path.resolve(modelDir))
    const [category, creatorRaw, collection, name] = segments
    const creator = creatorRaw === "Unknown Creator" ? "Inconnu" : creatorRaw

    // Licence / personnage : Info.nfo d'abord, puis nom entre parenthèses.
    let license: string | undefined
    let character: string | undefined
    let referenceParts: number | undefined
    const nfo = readInfoNfo(modelDir)
    if (nfo?.series) {
      license = nfo.series
      character = nfo.character
      try {
        referenceParts = countReferenceParts(readFileSync(path.join(modelDir, "Info.nfo"), "utf8"))
      } catch { /* déjà lu ailleurs */ }
    } else {
      const fromName = extractFromFolderName(name)
      license = fromName.license
      character = fromName.character
    }
    if (license) observations.set(license.toLowerCase(), license)
    else noLicense.push({ path: modelDir, name })

    const type = classifyType(category, name)
    const files = listFiles(modelDir)
    fileCount += files.length
    const completeness = detectCompleteness({
      files: files.map((f) => ({ rel: f.rel, ext: f.ext })),
      referenceParts,
    })

    // Source de vérité : .meta3d.json (champs verrouillés préservés).
    const existing = readMeta(modelDir)
    writeMeta(modelDir, {
      license: existing?.locks["license"] ? undefined : license ?? existing?.license,
      character: existing?.locks["character"] ? undefined : character ?? existing?.character,
      creator: existing?.locks["creator"] ? undefined : creator,
      type: existing?.locks["type"] ? undefined : type,
    })

    // Variantes : sous-dossiers reconnus + « Racine » pour les fichiers à plat.
    const variantNames = new Map<string, string>() // nom → kind
    let entries
    try {
      entries = readdirSync(modelDir, { withFileTypes: true })
    } catch {
      entries = []
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const recognized = recognizeVariant(e.name)
      if (recognized) variantNames.set(e.name, recognized.kind)
    }

    tx(modelDir)

    function tx(modelDir: string) {
      db.transaction(() => {
        upsertModel.run({
          path: modelDir,
          category,
          creator,
          collection,
          name,
          license: license ?? null,
          character_name: character ?? null,
          type,
          completeness,
        })
        const { id } = getModelId.get(modelDir) as { id: number }

        deleteVariants.run(id)
        insertVariant.run(id, ROOT_VARIANT, "autre")
        for (const [vName, kind] of variantNames) insertVariant.run(id, vName, kind)

        // Géométrie : on ne reparse que les STL nouveaux ou modifiés.
        const prevFiles = new Map(
          existingFiles.all(id).map((r: { rel_path: string; size: number; bbox_json: string | null }) => [r.rel_path, r]),
        )

        deleteFiles.run(id)
        for (const f of files) {
          const topFolder = f.rel.includes("/") ? f.rel.split("/")[0] : ROOT_VARIANT
          const vRow = getVariantId.get(id, variantNames.has(topFolder) ? topFolder : ROOT_VARIANT) as
            | { id: number }
            | undefined
          let bboxJson: string | null = null
          let volume: number | null = null
          if (PARSEABLE_MESH_EXTS.has(f.ext) && f.size > 0 && f.size < 500 * 1024 * 1024) {
            const prev = prevFiles.get(f.rel)
            if (prev?.bbox_json && prev.size === f.size) {
              bboxJson = prev.bbox_json
              try { volume = JSON.parse(bboxJson).volumeMm3 ?? null } catch { /* ignore */ }
            } else {
              try {
                const info = parseMesh(f.ext, readFileSync(f.abs))
                if (info) {
                  bboxJson = JSON.stringify({ ...info, volumeMm3: Math.round(info.volumeMm3) })
                  volume = Math.round(info.volumeMm3)
                }
              } catch { /* maillage illisible : dimensions plus tard */ }
            }
          }
          const isImage = [".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(f.ext) ? 1 : 0
          insertFile.run(id, vRow?.id ?? null, f.rel, f.ext, f.size, isImage, bboxJson, volume)
        }

        deleteFts.run(id)
        insertFts.run(id, name, license ?? "", character ?? "")
      })()
    }
  }

  walk(config.libraryPath, [])
  buildDictionary(observations, config.appdata)
  reconcileOrphans(knownModelPaths)

  // Dernier recours : suggestion IA (Ollama optionnel), limitée par passage.
  if (config.ollamaUrl && noLicense.length > 0) {
    const setVerify = db.prepare("UPDATE models SET verify_state = ?, verify_suggestion = ? WHERE path = ?")
    let suggested = 0
    for (const item of noLicense.slice(0, config.aiMaxPerScan)) {
      const sug = await suggestLicense(item.name)
      if (!sug || sug.score <= 0) continue
      suggested++
      if (sug.score >= config.aiThreshold) {
        // Confiance suffisante : licence appliquée (non verrouillée, le robot peut la réévaluer).
        writeMeta(item.path, { license: sug.license })
        db.prepare("UPDATE models SET license = ?, verify_state = 'ok', verify_suggestion = NULL WHERE path = ?").run(sug.license, item.path)
      } else {
        // Sous le seuil : file « À vérifier », la licence reste vide tant que l'humain n'a pas tranché.
        writeMeta(item.path, { license_suggestion: sug.license })
        setVerify.run("a_verifier", `${sug.license} (${Math.round(sug.score * 100)} %)`, item.path)
      }
    }
    if (suggested > 0) console.log(`[robot] IA : ${suggested} suggestion(s) de licence`)
  }

  db.prepare(
    "INSERT INTO scan_state (key, value) VALUES ('last_full_scan', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run()

  return { models: modelCount, files: fileCount, durationMs: Date.now() - started }
}