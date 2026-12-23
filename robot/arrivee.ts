import { readdirSync, statSync, existsSync, mkdirSync, rmSync, copyFileSync, readFileSync } from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import AdmZip from "adm-zip"
import { getDb } from "../shared/db"
import { config } from "./config"
import { extractFromFolderName, readInfoNfo } from "./licenses"
import { classifyType } from "./types"
import { configuredLayout, layoutFor, UNKNOWN_LICENSE } from "./layout"

/**
 * Watched arrival folder: drop a .zip or a folder there;
 * the robot extracts, classifies and proposes a Category / Creator /
 * Collection / Model destination. High confidence → automatic tidying. Otherwise
 * the “To tidy” queue with a pre-filled proposal. Never overwrite: suffix +
 * “possible duplicate” warning. Verified move (identical file sizes)
 * avant de retirer la source).
 */

const MESH_EXTS = new Set([".stl", ".obj", ".3mf", ".ply", ".amf", ".off", ".glb", ".gltf"])
const ARCHIVE_EXTS = new Set([".zip", ".rar", ".7z"])

interface Proposal {
  category: string
  license?: string
  creator: string
  collection: string
  name: string
}

/** Category folder already used for this type in the library, else a default. */
function typeToCategory(type: string): string {
  const row = getDb()
    .prepare("SELECT category FROM models WHERE type = ? AND category != '' AND missing_since IS NULL GROUP BY category ORDER BY COUNT(*) DESC LIMIT 1")
    .get(type) as { category: string } | undefined
  if (row) return row.category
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

/** Verified recursive copy: every file is checked size by size. */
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

/** Same folder levels as the rest of the library (the depth seen by the last scan). */
export function targetSegments(proposal: Proposal): string[] {
  const seen = getDb().prepare("SELECT value FROM scan_state WHERE key = 'model_depth'").get() as { value: string } | undefined
  const configured = configuredLayout()
  const layout = (!config.layout && seen && layoutFor(Number(seen.value), configured)) || configured
  const values = { ...proposal, license: proposal.license || UNKNOWN_LICENSE, model: proposal.name }
  // A name is one folder: it can never climb out of the library.
  return layout.map((field) => values[field].replace(/[/\\\0]/g, "-").replace(/^\.+$/, "-").trim() || "-")
}

/** Moves a folder into the library without overwriting anything. */
function placeInLibrary(sourceDir: string, proposal: Proposal): { target: string; duplicate: boolean } {
  const base = path.join(config.libraryPath, ...targetSegments(proposal))
  let target = base
  let suffix = 2
  while (existsSync(target)) {
    target = `${base}-${suffix}`
    suffix++
  }
  const duplicate = target !== base
  verifiedCopy(sourceDir, target)
  // The source is only removed after the size verification (above).
  rmSync(sourceDir, { recursive: true, force: true })
  return { target, duplicate }
}

function propose(sourceRoot: string): Proposal & { confidence: "haute" | "basse"; note?: string } {
  // Clean name: extracted folder (timestamp prefix stripped), or zip name without extension.
  let name = path.basename(sourceRoot).replace(/^\d{10,}-/, "")
  const fromName = extractFromFolderName(name)
  const nfo = readInfoNfo(sourceRoot)

  const license = nfo?.series ?? fromName.license
  // High confidence: Info.nfo reference, or a full “Character (License)” name.
  const confidence: "haute" | "basse" = nfo || (fromName.license && fromName.character) ? "haute" : "basse"

  if (!name.includes("(") && license) name = `${fromName.character ?? name} (${license})`

  return {
    category: typeToCategory(classifyType("", name)),
    license,
    creator: "Unknown Creator", // never guessed: the user fills it in via the queue
    collection: "Uncategorized",
    name,
    confidence,
    note: license ? `license detected: ${license}` : undefined,
  }
}

/**
 * SHA-256 fingerprint of incoming 3D files — computed at import only,
 * never on the existing library. Used to detect duplicates between
 * successive drops.
 */
function hashMeshFiles(dir: string): Record<string, string> {
  const hashes: Record<string, string> = {}
  let count = 0
  function walk(d: string) {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (count >= 200) return // guard: stop on huge packs
      const full = path.join(d, e.name)
      if (e.isDirectory()) walk(full)
      else if (MESH_EXTS.has(path.extname(e.name).toLowerCase())) {
        try {
          const stat = statSync(full)
          if (stat.size > 0 && stat.size < 500 * 1024 * 1024) {
            hashes[path.relative(dir, full)] = createHash("sha256").update(readFileSync(full)).digest("hex")
            count++
          }
        } catch { /* unreadable file: skipped */ }
      }
    }
  }
  try {
    walk(dir)
  } catch { /* dossier illisible */ }
  return hashes
}

/** Possible duplicate? Fingerprints already seen on a previous tidy-up. */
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

/** Processes one arrival-folder entry (zip or folder). */
export function processArrivalEntry(entryPath: string): { action: string; detail?: string } {
  const db = getDb()
  const stat = statSync(entryPath)
  const ext = path.extname(entryPath).toLowerCase()

  // Already processed?
  const seen = db.prepare("SELECT id, status FROM tidy_queue WHERE source_path = ?").get(entryPath) as
    | { id: number; status: string }
    | undefined
  if (seen && seen.status !== "en_attente") return { action: "already-processed" }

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
      // .rar / .7z: not extracted (no guaranteed binary), flagged.
      if (!seen) {
        db.prepare(
          "INSERT INTO tidy_queue (source_path, proposed_json, confidence, status, note) VALUES (?, ?, 'basse', 'en_attente', ?)",
        ).run(entryPath, JSON.stringify({ name: path.basename(entryPath, ext) }), `archive ${ext} to extract manually`)
      }
      return { action: "unsupported-archive", detail: `${ext} flagged in the queue` }
    }
  }

  if (!hasMeshFiles(workDir)) {
    if (!seen) {
      db.prepare(
        "INSERT INTO tidy_queue (source_path, extracted_to, proposed_json, confidence, status, note) VALUES (?, ?, '{}', 'basse', 'en_attente', ?)",
      ).run(entryPath, extractedTo, "no 3D file found")
    }
    return { action: "empty", detail: "no 3D file — flagged" }
  }

  // Duplicates: incoming-file fingerprints compared with previous drops.
  const hashes = hashMeshFiles(workDir)
  const duplicateOf = findDuplicate(hashes)

  const proposal = propose(workDir)
  const { category, license, creator, collection, name } = proposal
  let confidence = proposal.confidence
  if (duplicateOf) {
    // Doublon possible : jamais de rangement automatique, direction la file.
    confidence = "basse"
    proposal.note = `possible duplicate with ${path.basename(duplicateOf)} imported earlier`
  }

  const hashesJson = JSON.stringify(hashes)

  if (confidence === "haute") {
    // Automatic tidying, never overwriting.
    const { target, duplicate } = placeInLibrary(workDir, { category, license, creator, collection, name })
    db.prepare(
      "INSERT INTO tidy_queue (source_path, extracted_to, proposed_json, confidence, status, note, file_hashes_json) VALUES (?, ?, ?, 'haute', 'range', ?, ?) ON CONFLICT(source_path) DO UPDATE SET status = 'range', note = excluded.note, file_hashes_json = excluded.file_hashes_json",
    ).run(entryPath, workDir, JSON.stringify({ category, license, creator, collection, name }), duplicate ? "possible duplicate: suffix added" : null, hashesJson)
    return { action: "auto-filed", detail: target }
  }

  db.prepare(
    `INSERT INTO tidy_queue (source_path, extracted_to, proposed_json, confidence, status, note, file_hashes_json)
     VALUES (?, ?, ?, 'basse', 'en_attente', ?, ?)
     ON CONFLICT(source_path) DO UPDATE SET proposed_json = excluded.proposed_json, note = excluded.note, file_hashes_json = excluded.file_hashes_json`,
  ).run(entryPath, workDir, JSON.stringify({ category, license, creator, collection, name }), proposal.note ?? null, hashesJson)
  return { action: "mis en file « À ranger »" }
}

/** Arrival-folder pass: processes each new entry. */
export function scanArrivee(): number {
  if (!config.arriveePath || !existsSync(config.arriveePath)) return 0
  let processed = 0
  for (const entry of readdirSync(config.arriveePath)) {
    const full = path.join(config.arriveePath, entry)
    try {
      const result = processArrivalEntry(full)
      if (!result.action.startsWith("already")) processed++
    } catch (err) {
      console.error(`[robot] arrival: failure on ${entry}:`, (err as Error).message)
    }
  }
  return processed
}

/** Validates a proposal from the “To tidy” queue. */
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
    duplicate ? "possible duplicate: suffix added" : `filed into ${target}`,
    id,
  )
  return { target, duplicate }
}

export function dismissTidy(id: number) {
  getDb().prepare("UPDATE tidy_queue SET status = 'ignore' WHERE id = ?").run(id)
}