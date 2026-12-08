/**
 * Géométrie : boîte englobante et volume d'un maillage STL (binaire ou ASCII).
 * Utilisé pour « ça rentre », l'échelle maximale et l'estimation résine.
 * Calculé une fois par fichier, stocké en base (bbox_json, volume_mm3).
 */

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
export const MESH_EXTS = new Set([".stl"])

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