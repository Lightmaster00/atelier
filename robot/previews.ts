import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync, gzipSync } from "node:zlib"
import { MeshoptSimplifier } from "meshoptimizer/simplifier"
import { getDb } from "../shared/db"
import { PARSEABLE_MESH_EXTS, readMeshFile } from "../shared/geometry"
import type { Bbox, TriangleTap } from "../shared/geometry"
import { arrange, defaultGroup, detectUp, isInPlace, stand, standBox } from "../shared/assembly"
import { modelUp } from "../shared/summary"
import { decodePreview, encodePreview } from "../shared/preview-format"
import type { PreviewMesh } from "../shared/preview-format"
import { renderParts } from "./render"
import { config } from "./config"

/**
 * Background reading of the meshes: dimensions and volume, then a light copy
 * for the browser and a picture of the whole model. Everything is written in
 * appdata; the library is only read.
 */
const breathe = () => new Promise<void>((resolve) => setImmediate(resolve))
const previewDir = () => path.join(config.appdata, "previews")
export const previewPath = (key: string) => path.join(previewDir(), key.slice(0, 2), key)

function store(key: string, data: Uint8Array) {
  const target = previewPath(key)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(`${target}.tmp`, data)
  renameSync(`${target}.tmp`, target)
}

/** Triangles for one part: a small model gets detail, a 100-part one stays light. */
export function triangleBudget(parts: number): number {
  return Math.round(Math.min(24_000, Math.max(2500, 60_000 / Math.max(parts, 1))))
}

/**
 * Light copy of a mesh. Vertices are merged on a fine grid while the file is
 * read (memory does not depend on its size), then simplified.
 */
export async function buildPreview(bbox: Bbox, read: (tap: TriangleTap) => void, budget: number): Promise<PreviewMesh | null> {
  const N = 176
  const reach = Math.max(...[0, 1, 2].map((a) => bbox.max[a]! - bbox.min[a]!))
  if (!(reach > 0)) return null
  const step = reach / (N - 1)
  const [mx, my, mz] = bbox.min
  const cells = new Int32Array(N * N * N).fill(-1)
  const sums: number[] = [], counts: number[] = [], indices: number[] = []
  const seen = new Set<number>()
  const vertex = (x: number, y: number, z: number) => {
    const cell = Math.round((x - mx) / step) + N * (Math.round((y - my) / step) + N * Math.round((z - mz) / step))
    let i = cells[cell]!
    if (i < 0) {
      i = cells[cell] = counts.length
      counts.push(0)
      sums.push(0, 0, 0)
    }
    if (counts[i]! < 64) { // enough for a good average
      counts[i]!++
      sums[i * 3]! += x; sums[i * 3 + 1]! += y; sums[i * 3 + 2]! += z
    }
    return i
  }
  read((ax, ay, az, bx, by, bz, cx, cy, cz) => {
    const sum = ax + ay + az + bx + by + bz + cx + cy + cz
    if (!Number.isFinite(sum)) return
    const a = vertex(ax, ay, az), b = vertex(bx, by, bz), c = vertex(cx, cy, cz)
    if (a === b || b === c || a === c) return
    // Same triangle seen twice on the grid: kept once.
    const [p, q, r] = a < b && a < c ? [a, b, c] : b < c ? [b, c, a] : [c, a, b]
    const key = (p! * 200_000 + q!) * 200_000 + r!
    if (counts.length < 200_000) {
      if (seen.has(key)) return
      seen.add(key)
    }
    indices.push(p!, q!, r!)
  })
  if (indices.length === 0) return null

  const positions = new Float32Array(sums.length)
  for (let i = 0; i < sums.length; i++) positions[i] = sums[i]! / counts[Math.floor(i / 3)]!
  await MeshoptSimplifier.ready
  let light: Uint32Array = Uint32Array.from(indices)
  if (light.length > budget * 3) light = MeshoptSimplifier.simplify(light, positions, 3, budget * 3, 0.05, ["Prune"])[0]
  if (light.length === 0) light = Uint32Array.from(indices)

  const [remap, unique] = MeshoptSimplifier.compactMesh(light)
  const compact = new Float32Array(unique * 3)
  for (let i = 0; i < remap.length; i++) {
    const to = remap[i]!
    if (to < unique) compact.set(positions.subarray(i * 3, i * 3 + 3), to * 3)
  }
  return { positions: compact, indices: light }
}

const EXTS = [...PARSEABLE_MESH_EXTS]
const IN = EXTS.map(() => "?").join(",")
const PENDING = `f.geometry_done = 0 AND f.size > 0 AND m.missing_since IS NULL AND f.ext IN (${IN})`

/**
 * Reads the meshes not read yet, for at most `budgetMs`. First the models
 * someone just opened, then the shortlist and the print queue, then the rest
 * (`askedOnly`: not the rest, the disks are busy showing pages).
 */
export async function computeGeometry(budgetMs: number, askedOnly = () => false): Promise<{ done: number; left: number }> {
  const db = getDb()
  const COLUMNS = "f.id, f.model_id, f.rel_path, f.ext, f.size, m.path, m.mesh_count"
  const first = (source: string) => db.prepare(
    `SELECT ${COLUMNS} FROM model_files f JOIN models m ON m.id = f.model_id
     WHERE f.model_id IN (${source}) AND ${PENDING} ORDER BY f.model_id, f.id LIMIT 1`,
  )
  // Whole-library queries stay on the index of unread files: fast with 100,000 of them.
  const queues = [first("SELECT model_id FROM preview_requests"), first("SELECT model_id FROM shortlist UNION SELECT model_id FROM print_queue")]
  const following = db.prepare(
    `SELECT ${COLUMNS} FROM model_files f JOIN models m ON m.id = f.model_id
     WHERE ${PENDING} ORDER BY f.model_id, f.id LIMIT 1`,
  )
  const save = db.prepare("UPDATE model_files SET bbox_json = ?, volume_mm3 = ?, preview = ?, geometry_done = 1 WHERE id = ? AND size = ?")
  const remaining = db.prepare(`SELECT 1 FROM model_files f JOIN models m ON m.id = f.model_id WHERE f.model_id = ? AND ${PENDING} LIMIT 1`)
  const until = Date.now() + budgetMs
  let done = 0

  db.prepare(`DELETE FROM preview_requests WHERE model_id NOT IN (SELECT f.model_id FROM model_files f JOIN models m ON m.id = f.model_id WHERE ${PENDING})`).run(...EXTS)

  // Pictures left out by a restart, or outdated by a changed part.
  if (config.previews) {
    const undrawn = db.prepare(
      `SELECT m.id FROM models m WHERE m.render IS NULL AND m.missing_since IS NULL
         AND EXISTS (SELECT 1 FROM model_files f WHERE f.model_id = m.id AND f.preview IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM model_files f WHERE f.model_id = m.id AND f.geometry_done = 0 AND f.size > 0 AND f.ext IN (${IN}))
       LIMIT 25`,
    ).all(...EXTS) as Array<{ id: number }>
    for (const m of undrawn) {
      try { drawModel(m.id) } catch (err) { console.warn(`[robot] picture of model ${m.id}: ${(err as Error).message}`) }
      await breathe()
    }
  }
  do { // at least one part per call
    const f = (queues[0]!.get(...EXTS) ?? queues[1]!.get(...EXTS) ?? (askedOnly() ? undefined : following.get(...EXTS))) as
      | { id: number; model_id: number; rel_path: string; ext: string; size: number; path: string; mesh_count: number }
      | undefined
    if (!f) break
    let bbox: string | null = null, volume: number | null = null, preview: string | null = null
    const file = path.join(f.path, f.rel_path)
    try {
      const info = readMeshFile(file, f.ext)
      if (info === "too-large") console.warn(`[robot] ${file}: too large to be measured in this format`)
      else if (info) {
        volume = Math.round(info.volumeMm3)
        bbox = JSON.stringify({ ...info, volumeMm3: volume })
        if (config.previews) {
          const mesh = await buildPreview(info.bbox, (tap) => { readMeshFile(file, f.ext, tap) }, triangleBudget(f.mesh_count))
          if (mesh) {
            const key = `${createHash("sha1").update(`${file}\0${f.size}`).digest("hex")}.atp`
            store(key, gzipSync(encodePreview(mesh)))
            preview = key
          }
        }
      }
    } catch (err) {
      console.warn(`[robot] ${file}: ${(err as Error).message}`)
    }
    save.run(bbox, volume, preview, f.id, f.size)
    done++
    if (!remaining.get(f.model_id, ...EXTS)) {
      if (config.previews) {
        try {
          drawModel(f.model_id)
        } catch (err) {
          console.warn(`[robot] picture of ${f.path}: ${(err as Error).message}`)
        }
      }
      db.prepare("DELETE FROM preview_requests WHERE model_id = ?").run(f.model_id)
    }
    await breathe()
  } while (Date.now() < until)
  const { n } = db.prepare(`SELECT COUNT(*) AS n FROM model_files f JOIN models m ON m.id = f.model_id WHERE ${PENDING}`).get(...EXTS) as { n: number }
  return { done, left: n }
}

/** Picture of the whole model, used when it has no photo. */
export function drawModel(modelId: number) {
  const db = getDb()
  const rows = db.prepare(
    `SELECT f.id, f.rel_path, f.preview, f.bbox_json, f.volume_mm3, v.name AS variant FROM model_files f LEFT JOIN variants v ON v.id = f.variant_id
     WHERE f.model_id = ? AND f.preview IS NOT NULL ORDER BY f.id`,
  ).all(modelId) as Array<{ id: number; rel_path: string; preview: string; bbox_json: string; volume_mm3: number | null; variant: string | null }>
  const group = defaultGroup(rows.map((r) => ({ ...r, hasMesh: true, bbox: JSON.parse(r.bbox_json).bbox as Bbox }))).files.slice(0, 200)
  const loaded = group.flatMap((r) => {
    const file = previewPath(r.preview)
    const mesh = existsSync(file) ? decodePreview(gunzipSync(readFileSync(file))) : null
    return mesh ? [{ id: r.id, bbox: r.bbox, preview: r.preview, mesh }] : []
  })
  if (loaded.length === 0) return
  const inPlace = isInPlace(loaded)
  db.prepare("UPDATE models SET up = ? WHERE id = ?").run(detectUp(loaded, inPlace), modelId)
  const up = modelUp(db, modelId)
  const parts = loaded.map((p) => ({ ...p, bbox: standBox(up, p.bbox) }))
  const offsets = arrange(parts, inPlace)
  const meshes = parts.map(({ id, mesh }) => {
    if (up !== "z") for (let i = 0; i < mesh.positions.length; i += 3) mesh.positions.set(stand(up, mesh.positions[i]!, mesh.positions[i + 1]!, mesh.positions[i + 2]!), i)
    return { mesh, offset: offsets.get(id)! }
  })
  const png = renderParts(meshes)
  if (!png) return
  const key = `${createHash("sha1").update(`${modelId}\0${up}\0${parts.map((p) => p.preview).join()}`).digest("hex")}.png`
  store(key, png)
  db.prepare("UPDATE models SET render = ? WHERE id = ?").run(key, modelId)
}

/** Removes previews no file refers to any more. */
export function prunePreviews(): number {
  const db = getDb()
  const used = new Set((db.prepare("SELECT preview AS k FROM model_files WHERE preview IS NOT NULL UNION SELECT render FROM models WHERE render IS NOT NULL").all() as Array<{ k: string }>).map((r) => r.k))
  if (!existsSync(previewDir())) return 0
  let removed = 0
  for (const shard of readdirSync(previewDir())) {
    for (const file of readdirSync(path.join(previewDir(), shard))) {
      if (used.has(file)) continue
      rmSync(path.join(previewDir(), shard, file), { force: true })
      removed++
    }
  }
  return removed
}
