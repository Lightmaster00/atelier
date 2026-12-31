import { readdirSync } from "node:fs"
import path from "node:path"

/**
 * Completeness:
 *  - “Complete” / “Incomplete (x/y)” when a reference list exists (Info.nfo);
 *  - “Probably incomplete” for numbered series with a hole. A left arm alone says nothing: the
 *    other one is often part of the body;
 *  - “Archive to extract” when only .zip/.rar/.7z are present;
 *  - “Empty” without any 3D file; otherwise “Unverified”.
 * The manual status always wins (handled elsewhere).
 */

export const MESH_EXTS = new Set([".stl", ".obj", ".3mf", ".ply", ".amf", ".off", ".glb", ".gltf"])
const ARCHIVE_EXTS = new Set([".zip", ".rar", ".7z"])

export interface CompletenessInput {
  files: Array<{ rel: string; ext: string }>
  referenceParts?: number // number of parts listed in Info.nfo, when available
}

/** Parses the part list of an Info.nfo (<Part> or <Parts><Part .../>). */
export function countReferenceParts(nfoText: string): number | undefined {
  const parts = nfoText.match(/<Part[\s>]/gi)
  return parts && parts.length > 0 ? parts.length : undefined
}

/** part_1, part_2, part_4… Sizes (25, 32, 40) and catalogue numbers are not a series: it starts at 0 or 1 and has more parts than holes. */
function hasGap(names: string[]): boolean {
  const series = new Map<string, Set<number>>()
  for (const name of names) {
    // 561_13_13_blade_fdm: a catalogue number, then the part's own, twice.
    const part = name.match(/^(\d{2,4})_(\d{1,3})_\2(?:_|$).*?(fdm|sla)?(?:_\d+)?$/)
    if (part) {
      const id = `${part[1]} ${part[3] ?? ""}`
      series.set(id, (series.get(id) ?? new Set<number>()).add(Number(part[2])))
      continue
    }
    const m = name.match(/^([a-zà-ÿ_\- ]+?)[\s_-]*(\d{1,3})(?:[\s_-]*(?:(?:-|_|to|&|\+)[\s_-]*(\d{1,3})|[a-z]))?$/)
    if (!m) continue
    const prefix = m[1]!.replace(/[\s_-]+$/, ""), from = Number(m[2]), to = m[3] ? Number(m[3]) : from
    const nums = series.get(prefix) ?? new Set<number>()
    series.set(prefix, nums)
    for (let i = from; i <= to && i - from < 50; i++) nums.add(i)
    nums.add(from)
  }
  for (const [id, nums] of series) {
    // Connectors are shared: 561_10_10_lock has no fdm or sla in its name.
    if (/^\d+ [a-z]/.test(id)) for (const n of series.get(id.replace(/[a-z]+$/, "")) ?? []) nums.add(n)
    if (nums.size < 3 || /^\d+ $/.test(id) && (series.has(`${id}fdm`) || series.has(`${id}sla`))) continue
    const last = Math.max(...nums), first = Math.min(...nums)
    const holes = last - first + 1 - nums.size
    if (first <= 1 && holes > 0 && holes * 2 < nums.size) return true
  }
  return false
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

  const names = meshFiles.map((f) => path.basename(f.rel, path.extname(f.rel)).toLowerCase())
  return hasGap(names) ? "probablement incomplet" : "non vérifié"
}

/** Lists the files of a folder (for reuse). */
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