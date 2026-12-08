import { readdirSync, statSync, existsSync, mkdirSync, rmSync, copyFileSync, readFileSync } from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import AdmZip from "adm-zip"
import { getDb } from "../shared/db"
import { config } from "./config"
import { extractFromFolderName, readInfoNfo } from "./licenses"
import { classifyType } from "./types"

/**
 * Dossier d'arrivée surveillé : on y dépose un .zip ou un dossier ;
 * le robot extrait, classe, propose une destination Catégorie / Créateur /
 * Collection / Modèle. Confiance haute → rangement automatique. Sinon file
 * « À ranger » avec proposition préremplie. Jamais d'écrasement : suffixe +
 * signalement « doublon possible ». Déplacement vérifié (taille identique
 * avant de retirer la source).
 */

const MESH_EXTS = new Set([".stl", ".obj", ".3mf", ".ply", ".amf", ".off", ".glb", ".gltf"])
const ARCHIVE_EXTS = new Set([".zip", ".rar", ".7z"])

interface Proposal {
  category: string
  creator: string
  collection: string
  name: string
}

/** Type → catégorie de la bibliothèque existante (Figurine, Déco…). */
function typeToCategory(type: string): string {
  return type === "Déco" ? "Déco" : "Figurine"
}

function hasMeshFiles(dir: string): boolean {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return false
  }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (hasMeshFiles(path.join(dir, e.name))) return true
    } else if (MESH_EXTS.has(path.extname(e.name).toLowerCase())) {
      return true
    }
  }
  return false
}

/** Copie récursive vérifiée : chaque fichier est contrôlé taille par taille. */
function verifiedCopy(src: string, dest: string) {
  mkdirSync(dest, { recursive: true })
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name)
    const d = path.join(dest, e.name)
    if (e.isDirectory()) verifiedCopy(s, d)
    else {
      copyFileSync(s, d)
      if (statSync(s).size !== statSync(d).size) {
        throw new Error(`taille differente apres copie : ${s}`)
      }
    }
  }
}

/** Déplace un dossier/répertoire vers la bibliothèque sans écrasement. */
function placeInLibrary(sourceDir: string, proposal: Proposal): { target: string; duplicate: boolean } {
  const base = path.join(
    config.libraryPath,
    proposal.category,
    proposal.creator,
    proposal.collection,
    proposal.name,
  )
  let target = base
  let suffix = 2
  while (existsSync(target)) {
    target = `${base}-${suffix}`
    suffix++
  }
  const duplicate = target !== base
  verifiedCopy(sourceDir, target)
  // La source n'est retirée qu'après vérification des tailles (ci-dessus).
  rmSync(sourceDir, { recursive: true, force: true })
  return { target, duplicate }
}

function propose(sourceRoot: string): Proposal & { confidence: "haute" | "basse"; note?: string } {
  // Nom propre : dossier extrait (préfixe horodatage retiré), ou nom du zip sans extension.
  let name = path.basename(sourceRoot).replace(/^\d{10,}-/, "")
  const fromName = extractFromFolderName(name)
  const nfo = readInfoNfo(sourceRoot)

  const license = nfo?.series ?? fromName.license
  // Confiance haute : référence Info.nfo, ou nom « Personnage (Licence) » complet.
  const confidence: "haute" | "basse" = nfo || (fromName.license && fromName.character) ? "haute" : "basse"

  if (!name.includes("(") && license) name = `${fromName.character ?? name} (${license})`

  return {
    category: typeToCategory(classifyType("", name)),
    creator: "Unknown Creator", // jamais deviné : l'utilisateur précise dans la file
    collection: "Uncategorized",
    name,
    confidence,
    note: license ? `licence détectée : ${license}` : undefined,
  }
}

/**
 * Empreinte SHA-256 des fichiers 3D entrants — calculée à l'import uniquement,
 * jamais sur la bibliothèque existante. Sert à détecter les doublons entre
 * dépôts successifs.
 */
function hashMeshFiles(dir: string): Record<string, string> {
  const hashes: Record<string, string> = {}
  let count = 0
  function walk(d: string) {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (count >= 200) return // garde-fou : on s'arrête aux gros packs
      const full = path.join(d, e.name)
      if (e.isDirectory()) walk(full)
      else if (MESH_EXTS.has(path.extname(e.name).toLowerCase())) {
        try {
          const stat = statSync(full)
          if (stat.size > 0 && stat.size < 500 * 1024 * 1024) {
            hashes[path.relative(dir, full)] = createHash("sha256").update(readFileSync(full)).digest("hex")
            count++
          }
        } catch { /* fichier illisible : ignoré */ }
      }
    }
  }
  try {
    walk(dir)
  } catch { /* dossier illisible */ }
  return hashes
}

/** Doublon possible ? Empreintes déjà vues sur un rangement précédent. */
function findDuplicate(hashes: Record<string, string>): string | null {
  const values = Object.values(hashes)
  if (values.length === 0) return null
  const db = getDb()
  const rows = db
    .prepare("SELECT source_path, file_hashes_json FROM tidy_queue WHERE status = 'range' AND file_hashes_json IS NOT NULL")
    .all() as Array<{ source_path: string; file_hashes_json: string }>
  for (const row of rows) {
    let prev: Record<string, string>
    try {
      prev = JSON.parse(row.file_hashes_json)
    } catch {
      continue
    }
    if (values.some((h) => Object.values(prev).includes(h))) return row.source_path
  }
  return null
}

/** Traite une entrée du dossier d'arrivée (zip ou dossier). */
export function processArrivalEntry(entryPath: string): { action: string; detail?: string } {
  const db = getDb()
  const stat = statSync(entryPath)
  const ext = path.extname(entryPath).toLowerCase()

  // Déjà traité ?
  const seen = db.prepare("SELECT id, status FROM tidy_queue WHERE source_path = ?").get(entryPath) as
    | { id: number; status: string }
    | undefined
  if (seen && seen.status !== "en_attente") return { action: "déjà traité" }

  let workDir = entryPath
  let extractedTo: string | null = null

  if (ARCHIVE_EXTS.has(ext)) {
    if (ext === ".zip") {
      const destDir = path.join(config.appdata, "arrivee-extrait", `${Date.now()}-${path.basename(entryPath, ext)}`)
      mkdirSync(destDir, { recursive: true })
      new AdmZip(entryPath).extractAllTo(destDir, false)
      extractedTo = destDir
      workDir = destDir
      // Le vrai contenu est souvent un sous-dossier : on descend d'un niveau s'il n'y en a qu'un.
      const children = readdirSync(destDir)
      if (children.length === 1) {
        const only = path.join(destDir, children[0])
        if (statSync(only).isDirectory()) workDir = only
      }
    } else {
      // .rar / .7z : non extraits (pas de binaire garanti), signalés.
      if (!seen) {
        db.prepare(
          "INSERT INTO tidy_queue (source_path, proposed_json, confidence, status, note) VALUES (?, ?, 'basse', 'en_attente', ?)",
        ).run(entryPath, JSON.stringify({ name: path.basename(entryPath, ext) }), `archive ${ext} à extraire manuellement`)
      }
      return { action: "archive non gérée", detail: `${ext} signalé dans la file` }
    }
  }

  if (!hasMeshFiles(workDir)) {
    if (!seen) {
      db.prepare(
        "INSERT INTO tidy_queue (source_path, extracted_to, proposed_json, confidence, status, note) VALUES (?, ?, '{}', 'basse', 'en_attente', ?)",
      ).run(entryPath, extractedTo, "aucun fichier 3D trouvé")
    }
    return { action: "vide", detail: "aucun fichier 3D — signalé" }
  }

  // Doublons : empreinte des fichiers entrants comparée aux dépôts précédents.
  const hashes = hashMeshFiles(workDir)
  const duplicateOf = findDuplicate(hashes)

  const proposal = propose(workDir)
  let { category, creator, collection, name } = proposal
  let confidence = proposal.confidence
  if (duplicateOf) {
    // Doublon possible : jamais de rangement automatique, direction la file.
    confidence = "basse"
    proposal.note = `doublon possible avec ${path.basename(duplicateOf)} importé précédemment`
  }

  const hashesJson = JSON.stringify(hashes)

  if (confidence === "haute") {
    // Rangement automatique, jamais d'écrasement.
    const { target, duplicate } = placeInLibrary(workDir, { category, creator, collection, name })
    db.prepare(
      "INSERT INTO tidy_queue (source_path, extracted_to, proposed_json, confidence, status, note, file_hashes_json) VALUES (?, ?, ?, 'haute', 'range', ?, ?) ON CONFLICT(source_path) DO UPDATE SET status = 'range', note = excluded.note, file_hashes_json = excluded.file_hashes_json",
    ).run(entryPath, workDir, JSON.stringify({ category, creator, collection, name }), duplicate ? "doublon possible : suffixe ajouté" : null, hashesJson)
    return { action: "rangé automatiquement", detail: target }
  }

  db.prepare(
    `INSERT INTO tidy_queue (source_path, extracted_to, proposed_json, confidence, status, note, file_hashes_json)
     VALUES (?, ?, ?, 'basse', 'en_attente', ?, ?)
     ON CONFLICT(source_path) DO UPDATE SET proposed_json = excluded.proposed_json, note = excluded.note, file_hashes_json = excluded.file_hashes_json`,
  ).run(entryPath, workDir, JSON.stringify({ category, creator, collection, name }), proposal.note ?? null, hashesJson)
  return { action: "mis en file « À ranger »" }
}

/** Passe sur le dossier d'arrivée : traite chaque entrée nouvelle. */
export function scanArrivee(): number {
  if (!config.arriveePath || !existsSync(config.arriveePath)) return 0
  let processed = 0
  for (const entry of readdirSync(config.arriveePath)) {
    const full = path.join(config.arriveePath, entry)
    try {
      const result = processArrivalEntry(full)
      if (!result.action.startsWith("déjà")) processed++
    } catch (err) {
      console.error(`[robot] arrivée : échec sur ${entry} :`, (err as Error).message)
    }
  }
  return processed
}

/** Valide un rangement proposé depuis la file « À ranger ». */
export function validateTidy(id: number, overrides?: Partial<Proposal>): { target: string; duplicate: boolean } | null {
  const db = getDb()
  const row = db.prepare("SELECT * FROM tidy_queue WHERE id = ? AND status = 'en_attente'").get(id) as
    | { id: number; source_path: string; extracted_to: string | null; proposed_json: string | null }
    | undefined
  if (!row) return null

  const sourceDir0 = row.extracted_to ?? row.source_path
  // Nom de repli : basename de la source, sans extension d'archive.
  const fallbackName = path.basename(sourceDir0).replace(/\.(zip|rar|7z)$/i, "")
  const proposal: Proposal = { category: "Figurine", creator: "Unknown Creator", collection: "Uncategorized", name: fallbackName, ...JSON.parse(row.proposed_json ?? "{}"), ...overrides }
  const sourceDir = row.extracted_to ?? row.source_path
  if (!existsSync(sourceDir)) return null

  const { target, duplicate } = placeInLibrary(sourceDir, proposal)
  db.prepare("UPDATE tidy_queue SET status = 'range', note = COALESCE(note || ' | ', '') || ? WHERE id = ?").run(
    duplicate ? "doublon possible : suffixe ajouté" : `rangé dans ${target}`,
    id,
  )
  return { target, duplicate }
}

export function dismissTidy(id: number) {
  getDb().prepare("UPDATE tidy_queue SET status = 'ignore' WHERE id = ?").run(id)
}