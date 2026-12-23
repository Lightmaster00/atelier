/**
 * Geometry: bounding box and volume of an STL mesh (binary or ASCII),
 * OBJ or 3MF. Used for “does it fit”, the max scale and resin estimation.
 * Computed once per file, stored in the database (bbox_json, volume_mm3).
 */
import { closeSync, fstatSync, openSync, readFileSync, readSync } from "node:fs"
import AdmZip from "adm-zip"

export interface Bbox {
  min: [number, number, number]
  max: [number, number, number]
}

export interface MeshInfo {
  bbox: Bbox
  volumeMm3: number
  triangles: number
}

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"])
export const MESH_EXTS = new Set([".stl", ".obj", ".3mf"])

/** Extensions whose geometry is read server-side (dimensions, volume). */
export const PARSEABLE_MESH_EXTS = new Set([".stl", ".obj", ".3mf"])

export function isImage(ext: string): boolean {
  return IMAGE_EXTS.has(ext.toLowerCase())
}

/** Receives each triangle while a mesh is read (used to build light previews). */
export type TriangleTap = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) => void

/** Bounding-box + signed-volume accumulator (tetrahedra). */
class MeshAccumulator {
  constructor(private tap?: TriangleTap) {}
  minX = Infinity; minY = Infinity; minZ = Infinity
  maxX = -Infinity; maxY = -Infinity; maxZ = -Infinity
  volume = 0
  triangles = 0

  addVertex(x: number, y: number, z: number) {
    if (x < this.minX) this.minX = x
    if (x > this.maxX) this.maxX = x
    if (y < this.minY) this.minY = y
    if (y > this.maxY) this.maxY = y
    if (z < this.minZ) this.minZ = z
    if (z > this.maxZ) this.maxZ = z
  }

  /** Signed volume: tetrahedron (a × b × c) / 6 — exact for closed meshes. */
  addTriangle(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) {
    this.triangles++
    this.tap?.(ax, ay, az, bx, by, bz, cx, cy, cz)
    this.volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6
  }

  result(): MeshInfo | null {
    if (this.triangles === 0) return null
    const box = [this.minX, this.minY, this.minZ, this.maxX, this.maxY, this.maxZ]
    if (!box.every(Number.isFinite)) return null
    return {
      bbox: { min: [this.minX, this.minY, this.minZ], max: [this.maxX, this.maxY, this.maxZ] },
      volumeMm3: Number.isFinite(this.volume) ? Math.abs(this.volume) : 0, // inverted winding gives a negative volume
      triangles: this.triangles,
    }
  }
}

/** Lines of a text mesh, decoded by slices: a 400 MB file never becomes one string. */
function* textLines(buffer: Buffer): Generator<string> {
  const SLICE = 8 * 1024 * 1024
  let rest = ""
  for (let at = 0; at < buffer.length; at += SLICE) {
    const lines = (rest + buffer.toString("latin1", at, Math.min(at + SLICE, buffer.length))).split("\n")
    rest = lines.pop()!
    yield* lines
  }
  yield rest
}

/**
 * Binary or text STL? Many binary files start with “solid” too, so the header
 * proves nothing: the size announced by the triangle count does.
 */
function isBinaryStl(buffer: Buffer): boolean {
  if (buffer.length < 84) return false
  const expected = 84 + buffer.readUInt32LE(80) * 50
  if (buffer.length === expected) return true
  const head = buffer.toString("latin1", 0, Math.min(buffer.length, 2048))
  return buffer.length > expected && !/^\s*solid[\s\S]*\bfacet\s+normal\b/i.test(head)
}

function addBinaryTriangles(acc: MeshAccumulator, buffer: Buffer, start: number, count: number) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  const v = new Float64Array(9)
  for (let t = 0, o = start + 12; t < count; t++, o += 50) {
    for (let k = 0; k < 9; k++) v[k] = view.getFloat32(o + k * 4, true)
    acc.addVertex(v[0]!, v[1]!, v[2]!)
    acc.addVertex(v[3]!, v[4]!, v[5]!)
    acc.addVertex(v[6]!, v[7]!, v[8]!)
    acc.addTriangle(v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!, v[6]!, v[7]!, v[8]!)
  }
}

/** Largest file loaded in one go. Binary STL files are read by slices and have no limit. */
export const MAX_IN_MEMORY = 500 * 1024 * 1024

/**
 * Reads a mesh file. Returns null when unreadable, "too-large" when the format
 * needs the whole file in memory and it does not reasonably fit.
 */
export function readMeshFile(file: string, ext: string, tap?: TriangleTap): MeshInfo | null | "too-large" {
  const fd = openSync(file, "r")
  try {
    const size = fstatSync(fd).size
    if (ext.toLowerCase() === ".stl" && size >= 84) {
      const head = Buffer.alloc(84)
      readSync(fd, head, 0, 84, 0)
      const count = head.readUInt32LE(80)
      if (size === 84 + count * 50) {
        const acc = new MeshAccumulator(tap)
        const PER_SLICE = 160_000 // 8 MB
        const slice = Buffer.allocUnsafe(Math.min(count, PER_SLICE) * 50)
        for (let done = 0; done < count; done += PER_SLICE) {
          const n = Math.min(PER_SLICE, count - done)
          let got = 0
          while (got < n * 50) {
            const r = readSync(fd, slice, got, n * 50 - got, 84 + done * 50 + got)
            if (r === 0) return null // truncated while reading
            got += r
          }
          addBinaryTriangles(acc, slice, 0, n)
        }
        return acc.result()
      }
    }
    if (size > MAX_IN_MEMORY) return "too-large"
    return parseMesh(ext, readFileSync(fd), tap)
  } finally {
    closeSync(fd)
  }
}

/** Reads a binary or text STL. Returns null when unreadable. */
export function parseStl(buffer: Buffer, tap?: TriangleTap): MeshInfo | null {
  const acc = new MeshAccumulator(tap)
  if (isBinaryStl(buffer)) {
    addBinaryTriangles(acc, buffer, 84, buffer.readUInt32LE(80))
    return acc.result()
  }

  const v: number[] = []
  for (const line of textLines(buffer)) {
    const m = /^\s*vertex\s+(\S+)\s+(\S+)\s+(\S+)/i.exec(line)
    if (!m) continue
    const x = Number(m[1]), y = Number(m[2]), z = Number(m[3])
    acc.addVertex(x, y, z)
    v.push(x, y, z)
    if (v.length === 9) {
      acc.addTriangle(v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!, v[6]!, v[7]!, v[8]!)
      v.length = 0
    }
  }
  return acc.result()
}

/**
 * Parses an OBJ (`v` vertices + `f` faces, polygons fan-triangulated).
 * Accepted faces: a, a/b, a/b/c, a//c, and negative indices (from the end).
 */
export function parseObj(buffer: Buffer, tap?: TriangleTap): MeshInfo | null {
  const verts: number[] = []
  const acc = new MeshAccumulator(tap)
  for (const line of textLines(buffer)) {
    if (/^v\s/.test(line)) {
      const p = line.trim().split(/\s+/)
      const x = Number(p[1]), y = Number(p[2]), z = Number(p[3])
      verts.push(x, y, z) // kept even when invalid: faces count every line
      if (Number.isFinite(x + y + z)) acc.addVertex(x, y, z)
    } else if (/^f\s/.test(line)) {
      const total = verts.length / 3
      const idx = line.trim().split(/\s+/).slice(1).map((token) => {
        const n = parseInt(token, 10)
        return n > 0 ? n - 1 : total + n
      })
      if (idx.length < 3 || idx.some((i) => !(i >= 0 && i < total))) continue
      for (let k = 1; k + 1 < idx.length; k++) {
        const a = idx[0]! * 3, b = idx[k]! * 3, c = idx[k + 1]! * 3
        acc.addTriangle(verts[a]!, verts[a + 1]!, verts[a + 2]!, verts[b]!, verts[b + 1]!, verts[b + 2]!, verts[c]!, verts[c + 1]!, verts[c + 2]!)
      }
    }
  }
  return acc.result()
}

/** Scale factor from the 3MF model unit attribute (default: millimeter). */
const UNIT_SCALE: Record<string, number> = { micron: 0.001, millimeter: 1, centimeter: 10, meter: 1000, inch: 25.4, foot: 304.8 }

/** 3MF transform: 4 rows of 3 values, applied to row vectors. */
type Matrix = number[]
const IDENTITY: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]

function multiply(a: Matrix, b: Matrix): Matrix {
  const out: Matrix = []
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 3; c++) {
      out.push(a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]! + (r === 3 ? b[9 + c]! : 0))
    }
  }
  return out
}

const attribute = (tag: string, name: string): string | undefined =>
  new RegExp(`(?:^|\\s)(?:\\w+:)?${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1]

function matrixOf(tag: string): Matrix {
  const values = (attribute(tag, "transform") ?? "").trim().split(/\s+/).map(Number)
  return values.length === 12 && values.every(Number.isFinite) ? values : IDENTITY
}

interface Object3mf { vertices: Float64Array; triangles: Uint32Array; components: Array<{ key: string; matrix: Matrix }>; printable: boolean }

/**
 * Parses a 3MF: every object placed on the plate, with its position, scale and
 * sub-objects (also when they live in other files of the archive).
 */
export function parse3mf(buffer: Buffer, tap?: TriangleTap): MeshInfo | null {
  const objects = new Map<string, Object3mf>()
  const placed: Array<{ key: string; matrix: Matrix }> = []
  let unit = 1
  try {
    const entries = new AdmZip(buffer).getEntries().filter((e) => !e.isDirectory && /\.model$/i.test(e.entryName))
    const main = entries.find((e) => /^3D\/[^/]*\.model$/i.test(e.entryName)) ?? entries[0]
    if (!main) return null
    const clean = (p: string) => p.replace(/^\/+/, "").toLowerCase()
    for (const entry of entries) {
      const file = clean(entry.entryName)
      const xml = entry.getData().toString("utf8")
      const keyOf = (tag: string) => {
        const other = attribute(tag, "path")
        return `${other ? clean(other) : file}#${attribute(tag, "objectid")}`
      }
      if (entry === main) unit = UNIT_SCALE[(attribute(/<model\b[^>]*/.exec(xml)?.[0] ?? "", "unit") ?? "millimeter").toLowerCase()] ?? 1

      const objectRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/g
      for (let o = objectRe.exec(xml); o; o = objectRe.exec(xml)) {
        const vertices: number[] = [], triangles: number[] = []
        const body = o[2]!
        const tagRe = /<(vertex|triangle)\b([^>]*)/g
        for (let m = tagRe.exec(body); m; m = tagRe.exec(body)) {
          if (m[1] === "vertex") vertices.push(...["x", "y", "z"].map((n) => Number(attribute(m![2]!, n))))
          else triangles.push(...["v1", "v2", "v3"].map((n) => Number(attribute(m![2]!, n)))) // 0-based in the 3MF standard
        }
        objects.set(`${file}#${attribute(o[1]!, "id")}`, {
          vertices: Float64Array.from(vertices),
          triangles: Uint32Array.from(triangles),
          components: (body.match(/<component\b[^>]*/g) ?? []).map((tag) => ({ key: keyOf(tag), matrix: matrixOf(tag) })),
          printable: !["support", "solidsupport", "other"].includes(attribute(o[1]!, "type") ?? "model"),
        })
      }
      if (entry === main) {
        for (const tag of xml.match(/<item\b[^>]*/g) ?? []) placed.push({ key: keyOf(tag), matrix: matrixOf(tag) })
      }
    }
  } catch {
    return null
  }
  // No plate described: every object counts once.
  if (placed.length === 0) {
    const used = new Set([...objects.values()].flatMap((o) => o.components.map((c) => c.key)))
    for (const key of objects.keys()) if (!used.has(key)) placed.push({ key, matrix: IDENTITY })
  }

  const acc = new MeshAccumulator(tap)
  let volume = 0
  const add = (key: string, matrix: Matrix, depth: number) => {
    const object = objects.get(key)
    if (!object?.printable || depth > 10) return // guard against loops
    const n = object.vertices.length / 3
    const points = new Float64Array(object.vertices.length)
    for (let i = 0; i < n; i++) {
      const x = object.vertices[i * 3]!, y = object.vertices[i * 3 + 1]!, z = object.vertices[i * 3 + 2]!
      for (let c = 0; c < 3; c++) points[i * 3 + c] = (x * matrix[c]! + y * matrix[3 + c]! + z * matrix[6 + c]! + matrix[9 + c]!) * unit
      if (Number.isFinite(points[i * 3]! + points[i * 3 + 1]! + points[i * 3 + 2]!)) acc.addVertex(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!)
    }
    acc.volume = 0
    for (let t = 0; t + 2 < object.triangles.length; t += 3) {
      const a = object.triangles[t]! * 3, b = object.triangles[t + 1]! * 3, c = object.triangles[t + 2]! * 3
      if (Math.max(a, b, c) >= points.length) continue
      acc.addTriangle(points[a]!, points[a + 1]!, points[a + 2]!, points[b]!, points[b + 1]!, points[b + 2]!, points[c]!, points[c + 1]!, points[c + 2]!)
    }
    if (Number.isFinite(acc.volume)) volume += Math.abs(acc.volume) // per object: a mirrored copy must not cancel another
    for (const child of object.components) add(child.key, multiply(child.matrix, matrix), depth + 1)
  }
  for (const item of placed) add(item.key, item.matrix, 0)
  acc.volume = volume
  return acc.result()
}

/** Analyse un maillage selon son extension. Renvoie null si format inconnu ou illisible. */
export function parseMesh(ext: string, buffer: Buffer, tap?: TriangleTap): MeshInfo | null {
  const e = ext.toLowerCase()
  if (e === ".stl") return parseStl(buffer, tap)
  if (e === ".obj") return parseObj(buffer, tap)
  if (e === ".3mf") return parse3mf(buffer, tap)
  return null
}

export interface FitResult {
  fits: boolean          // rentre dans quel sens qu'on le tourne
  fitsRotated: boolean   // only when rotating the part
  maxScale: number       // facteur d'agrandissement maximal (1 = tel quel)
}

/** « Ça rentre ? » : essaie les 6 orientations de la boîte englobante. */
export function fitInPrinter(bbox: Bbox, vx: number, vy: number, vz: number): FitResult {
  const dims = [bbox.max[0] - bbox.min[0], bbox.max[1] - bbox.min[1], bbox.max[2] - bbox.min[2]]
  const orientations = [
    [dims[0], dims[1], dims[2]],
    [dims[1], dims[0], dims[2]],
    [dims[0], dims[2], dims[1]],
    [dims[1], dims[2], dims[0]],
    [dims[2], dims[0], dims[1]],
    [dims[2], dims[1], dims[0]],
  ]
  let best = { scale: 0, rotated: false }
  for (const [i, o] of orientations.entries()) {
    const scale = Math.min(vx / o[0], vy / o[1], vz / o[2])
    if (scale > best.scale) best = { scale, rotated: i !== 0 }
  }
  return {
    fits: best.scale >= 1 && !best.rotated,
    fitsRotated: best.scale >= 1,
    maxScale: Math.floor(best.scale * 100) / 100,
  }
}

/** Dimensions en mm d'une boîte englobante. */
export function bboxDims(bbox: Bbox): [number, number, number] {
  return [
    Math.round((bbox.max[0] - bbox.min[0]) * 10) / 10,
    Math.round((bbox.max[1] - bbox.min[1]) * 10) / 10,
    Math.round((bbox.max[2] - bbox.min[2]) * 10) / 10,
  ]
}