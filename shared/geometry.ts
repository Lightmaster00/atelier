/**
 * Géométrie : boîte englobante et volume d'un maillage STL (binaire ou ASCII),
 * OBJ ou 3MF. Utilisé pour « ça rentre », l'échelle maximale et l'estimation résine.
 * Calculé une fois par fichier, stocké en base (bbox_json, volume_mm3).
 */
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

/** Extensions dont la géométrie est lue côté serveur (dimensions, volume). */
export const PARSEABLE_MESH_EXTS = new Set([".stl", ".obj", ".3mf"])

export function isImage(ext: string): boolean {
  return IMAGE_EXTS.has(ext.toLowerCase())
}

/** Analyse un STL binaire ou ASCII. Renvoie null si illisible. */
export function parseStl(buffer: Buffer): MeshInfo | null {
  if (buffer.length < 84) return null
  const triangleCount = buffer.readUInt32LE(80)
  const isBinary = buffer.length >= 84 + triangleCount * 50 && !isProbablyAscii(buffer)

  if (isBinary) {
    let minX = Infinity, minY = Infinity, minZ = Infinity
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
    let volume = 0
    let offset = 84
    for (let t = 0; t < triangleCount; t++) {
      const v: number[][] = []
      for (let i = 0; i < 3; i++) {
        const x = buffer.readFloatLE(offset + 12 + i * 12)
        const y = buffer.readFloatLE(offset + 16 + i * 12)
        const z = buffer.readFloatLE(offset + 20 + i * 12)
        v.push([x, y, z])
        if (x < minX) minX = x; if (x > maxX) maxX = x
        if (y < minY) minY = y; if (y > maxY) maxY = y
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z
      }
      // Volume signé : tétraèdre (a × b × c) / 6 — robuste pour maillages fermés.
      const [a, b, c] = v
      volume +=
        (a[0] * (b[1] * c[2] - b[2] * c[1]) -
          a[1] * (b[0] * c[2] - b[2] * c[0]) +
          a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
      offset += 50
    }
    if (!isFinite(volume) || volume < 0) volume = Math.abs(volume)
    return { bbox: { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] }, volumeMm3: volume, triangles: triangleCount }
  }

  // ASCII
  const text = buffer.toString("utf8", 0, Math.min(buffer.length, 50 * 1024 * 1024))
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  const re = /vertex\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/g
  let m: RegExpExecArray | null
  let vertexCount = 0
  while ((m = re.exec(text)) !== null) {
    const x = parseFloat(m[1]), y = parseFloat(m[2]), z = parseFloat(m[3])
    if (x < minX) minX = x; if (x > maxX) maxX = x
    if (y < minY) minY = y; if (y > maxY) maxY = y
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z
    vertexCount++
  }
  if (vertexCount === 0) return null
  // Un triangle ASCII = 3 lignes « vertex ».
  const triangles = Math.floor(vertexCount / 3)
  return { bbox: { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] }, volumeMm3: 0, triangles }
}

/** Accumulateur de boîte englobante + volume signé (tétraèdres). */
class MeshAccumulator {
  minX = Infinity; minY = Infinity; minZ = Infinity
  maxX = -Infinity; maxY = -Infinity; maxZ = -Infinity
  volume = 0
  triangles = 0

  addVertex(x: number, y: number, z: number) {
    if (x < this.minX) this.minX = x; if (x > this.maxX) this.maxX = x
    if (y < this.minY) this.minY = y; if (y > this.maxY) this.maxY = y
    if (z < this.minZ) this.minZ = z; if (z > this.maxZ) this.maxZ = z
  }

  addTriangle(a: number[], b: number[], c: number[]) {
    this.triangles++
    this.volume +=
      (a[0] * (b[1] * c[2] - b[2] * c[1]) -
        a[1] * (b[0] * c[2] - b[2] * c[0]) +
        a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
  }

  result(): MeshInfo | null {
    if (!isFinite(this.minX) || this.triangles === 0) return null
    let volume = this.volume
    // Maillage ouvert ou orientation incohérente : on retombe sur la valeur absolue,
    // comme pour le STL binaire (estimation « ordre de grandeur »).
    if (!isFinite(volume) || volume < 0) volume = Math.abs(volume)
    return { bbox: { min: [this.minX, this.minY, this.minZ], max: [this.maxX, this.maxY, this.maxZ] }, volumeMm3: volume, triangles: this.triangles }
  }
}

/** Analyse un OBJ (sommets `v` + faces `f`, polygons triangulés en éventail).
 *  Formats de face acceptés : f a, f a/b, f a/b/c, f a//c. Renvoie null si illisible. */
export function parseObj(buffer: Buffer): MeshInfo | null {
  const text = buffer.toString("utf8", 0, Math.min(buffer.length, 100 * 1024 * 1024))
  const verts: number[][] = []
  const acc = new MeshAccumulator()
  for (const line of text.split("\n")) {
    if (line.startsWith("v ") || line.startsWith("v\t")) {
      const p = line.trim().split(/\s+/)
      const x = parseFloat(p[1]), y = parseFloat(p[2]), z = parseFloat(p[3])
      if (!isFinite(x) || !isFinite(y) || !isFinite(z)) continue
      verts.push([x, y, z])
      acc.addVertex(x, y, z)
    } else if (line.startsWith("f ") || line.startsWith("f\t")) {
      // Indices OBJ 1-based ; négatifs = relatifs à la fin (rare, ignorés).
      const idx = line.trim().split(/\s+/).slice(1).map((tok) => {
        const n = parseInt(tok.split(/[\/]/)[0], 10)
        return n > 0 ? n - 1 : -1
      })
      if (idx.length < 3 || idx.some((i) => i < 0 || i >= verts.length)) continue
      // Triangulation en éventail depuis le premier sommet.
      for (let k = 1; k + 1 < idx.length; k++) {
        acc.addTriangle(verts[idx[0]], verts[idx[k]], verts[idx[k + 1]])
      }
    }
  }
  return acc.result()
}

/** Facteur d'échelle selon l'attribut unit du modèle 3MF (défaut : millimètre). */
const UNIT_SCALE: Record<string, number> = { millimeter: 1, meter: 1000, inch: 25.4, foot: 304.8, yard: 914.4 }

/** Analyse un 3MF (zip contenant 3D/3dmodel.model : <vertex> + <triangle>).
 *  Renvoie null si le zip ou le modèle est illisible. */
export function parse3mf(buffer: Buffer): MeshInfo | null {
  let xml: string
  try {
    const zip = new AdmZip(buffer)
    const entry = zip.getEntries().find((e: any) => !e.isDirectory && /3D\/.*\.model$/i.test(e.entryName)) ??
      zip.getEntries().find((e: any) => !e.isDirectory && /\.model$/i.test(e.entryName))
    if (!entry) return null
    xml = entry.getData().toString("utf8")
  } catch {
    return null
  }
  const head = xml.slice(0, 2000)
  const unitMatch = head.match(/unit="([a-zA-Z]+)"/)
  const scale = unitMatch ? UNIT_SCALE[unitMatch[1].toLowerCase()] ?? 1 : 1

  // Attributs XML dans n'importe quel ordre : on parse chaque balise puis ses attributs.
  const acc = new MeshAccumulator()
  const verts: number[][] = []
  const tagRe = /<(vertex|triangle)\b([^>]*)>/g
  let m: RegExpExecArray | null
  while ((m = tagRe.exec(xml)) !== null) {
    const attrs = m[2]
    if (m[1] === "vertex") {
      const x = parseFloat(/\bx="([-\d.eE+]+)"/.exec(attrs)?.[1] ?? "NaN") * scale
      const y = parseFloat(/\by="([-\d.eE+]+)"/.exec(attrs)?.[1] ?? "NaN") * scale
      const z = parseFloat(/\bz="([-\d.eE+]+)"/.exec(attrs)?.[1] ?? "NaN") * scale
      if (!isFinite(x) || !isFinite(y) || !isFinite(z)) continue
      verts.push([x, y, z])
      acc.addVertex(x, y, z)
    } else {
      const v1 = parseInt(/\bv1="(\d+)"/.exec(attrs)?.[1] ?? "0", 10)
      const v2 = parseInt(/\bv2="(\d+)"/.exec(attrs)?.[1] ?? "0", 10)
      const v3 = parseInt(/\bv3="(\d+)"/.exec(attrs)?.[1] ?? "0", 10)
      const p1 = verts[v1 - 1], p2 = verts[v2 - 1], p3 = verts[v3 - 1]
      if (p1 && p2 && p3) acc.addTriangle(p1, p2, p3)
    }
  }
  return acc.result()
}

/** Analyse un maillage selon son extension. Renvoie null si format inconnu ou illisible. */
export function parseMesh(ext: string, buffer: Buffer): MeshInfo | null {
  const e = ext.toLowerCase()
  if (e === ".stl") return parseStl(buffer)
  if (e === ".obj") return parseObj(buffer)
  if (e === ".3mf") return parse3mf(buffer)
  return null
}

function isProbablyAscii(buffer: Buffer): boolean {
  const head = buffer.subarray(0, Math.min(buffer.length, 512)).toString("latin1")
  return /solid|facet|vertex/i.test(head) && !/^[\x00-\x08]/.test(head.slice(80))
}

export interface FitResult {
  fits: boolean          // rentre dans quel sens qu'on le tourne
  fitsRotated: boolean   // seulement en tournant la pièce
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