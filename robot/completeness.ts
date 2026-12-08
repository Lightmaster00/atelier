import { readdirSync } from "node:fs"
import path from "node:path"

/**
 * Complétude :
 *  - « Complet » / « Incomplet (x/y) » quand une liste de référence existe (Info.nfo) ;
 *  - « Probablement incomplet » si série numérotée avec trou ou paire G/D bancale ;
 *  - « Archive à extraire » si seulement des .zip/.rar/.7z ;
 *  - « Vide » sans fichier 3D ; sinon « Non vérifié ».
 * Le statut manuel prime toujours (géré ailleurs).
 */

const MESH_EXTS = new Set([".stl", ".obj", ".3mf", ".ply", ".amf", ".off", ".glb", ".gltf"])
const ARCHIVE_EXTS = new Set([".zip", ".rar", ".7z"])

export interface CompletenessInput {
  files: Array<{ rel: string; ext: string }>
  referenceParts?: number // nombre de pièces listées dans Info.nfo, si disponible
}

/** Parse la liste de pièces d'un Info.nfo (<Part> ou <Parts><Part .../>). */
export function countReferenceParts(nfoText: string): number | undefined {
  const parts = nfoText.match(/<Part[\s>]/gi)
  return parts && parts.length > 0 ? parts.length : undefined
}

export function detectCompleteness(input: CompletenessInput): string {
  const meshFiles = input.files.filter((f) => MESH_EXTS.has(f.ext.toLowerCase()))
  if (meshFiles.length === 0) {
    const hasArchive = input.files.some((f) => ARCHIVE_EXTS.has(f.ext.toLowerCase()))
    return hasArchive ? "archive" : "vide"
  }

  if (input.referenceParts && input.referenceParts > 0) {
    const have = meshFiles.length
    const want = input.referenceParts
    return have >= want ? "complet" : `incomplet ${have}/${want}`
  }

  // Série numérotée avec trou ? part_1..part_n, arm1, step2...
  const numbersByPrefix = new Map<string, Set<number>>()
  for (const f of meshFiles) {
    const base = path.basename(f.rel, f.ext).toLowerCase()
    const m = base.match(/^([a-zà-ÿ_\- ]+?)[\s _-]?(\d{1,3})$/)
    if (!m) continue
    const prefix = m[1].replace(/[\s_\-]+$/, "")
    if (!numbersByPrefix.has(prefix)) numbersByPrefix.set(prefix, new Set())
    numbersByPrefix.get(prefix)!.add(parseInt(m[2], 10))
  }
  for (const nums of numbersByPrefix.values()) {
    const sorted = [...nums].sort((a, b) => a - b)
    if (sorted.length < 2) continue
    const full = sorted[sorted.length - 1]
    let missing = 0
    for (let i = sorted[0]; i <= full; i++) if (!nums.has(i)) missing++
    if (missing > 0) return "probablement incomplet"
  }

  // Paire gauche / droite bancale ?
  const lefts = meshFiles.filter((f) => /\b(left|gauche|_l\b|-l\.)|l_|_left/i.test(path.basename(f.rel))).length
  const rights = meshFiles.filter((f) => /\b(right|droite|_r\b|-r\.)|r_|_right/i.test(path.basename(f.rel))).length
  if ((lefts === 0) !== (rights === 0) || Math.abs(lefts - rights) > 0) {
    if (lefts !== rights && (lefts > 0 || rights > 0)) return "probablement incomplet"
  }

  return "non vérifié"
}

/** Liste les fichiers d'un dossier (pour réutilisation). */
export function listAllFiles(dir: string): Array<{ rel: string; ext: string }> {
  const out: Array<{ rel: string; ext: string }> = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (e.name === ".meta3d.json") continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) {
      for (const sub of listAllFiles(full)) out.push({ rel: path.join(e.name, sub.rel), ext: sub.ext })
    } else if (e.isFile()) {
      out.push({ rel: e.name, ext: path.extname(e.name).toLowerCase() })
    }
  }
  return out
}