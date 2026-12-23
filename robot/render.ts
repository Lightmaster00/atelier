import { crc32, deflateSync } from "node:zlib"
import type { PreviewMesh } from "../shared/preview-format"

/**
 * Small software renderer: draws a model from its preview meshes, without a
 * graphics card (a NAS has none). Three-quarter view, Z up, transparent
 * background so the picture fits the light and the dark theme.
 */
export interface RenderPart { mesh: PreviewMesh; offset: [number, number, number] }

const SS = 2 // each pixel is drawn 2×2 then averaged

export function renderParts(parts: RenderPart[], width = 480, height = 480): Buffer | null {
  const W = width * SS, H = height * SS
  const yaw = -0.55, pitch = 0.32
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  const projected = parts.map(({ mesh, offset }) => {
    const out = new Float32Array(mesh.positions.length)
    for (let i = 0; i < out.length; i += 3) {
      const x = mesh.positions[i]! + offset[0], y = mesh.positions[i + 1]! + offset[1], z = mesh.positions[i + 2]! + offset[2]
      const rx = x * cy - y * sy, depth = x * sy + y * cy // the viewer stands in front (−Y)
      out[i] = rx
      out[i + 1] = z * cp + depth * sp
      out[i + 2] = depth * cp - z * sp
      if (out[i]! < minX) minX = out[i]!
      if (out[i]! > maxX) maxX = out[i]!
      if (out[i + 1]! < minY) minY = out[i + 1]!
      if (out[i + 1]! > maxY) maxY = out[i + 1]!
    }
    return out
  })
  const scale = Math.min((W * 0.9) / (maxX - minX), (H * 0.9) / (maxY - minY))
  if (!Number.isFinite(scale) || scale <= 0) return null
  const ox = W / 2 - ((minX + maxX) / 2) * scale, oy = H / 2 + ((minY + maxY) / 2) * scale

  const zbuf = new Float32Array(W * H).fill(Infinity)
  const shade = new Float32Array(W * H)
  parts.forEach(({ mesh }, n) => {
    const p = projected[n]!
    const vn = new Float32Array(p.length) // smooth normals, in view space
    const idx = mesh.indices
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3
      const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
      const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
      for (const v of [a, b, c]) { vn[v] = vn[v]! + nx; vn[v + 1] = vn[v + 1]! + ny; vn[v + 2] = vn[v + 2]! + nz }
    }
    const light = new Float32Array(p.length / 3)
    for (let i = 0; i < light.length; i++) {
      let x = vn[i * 3]!, y = vn[i * 3 + 1]!, z = vn[i * 3 + 2]!
      const l = Math.hypot(x, y, z) || 1
      x /= l; y /= l; z /= l
      if (z > 0) { x = -x; y = -y; z = -z } // face the viewer, whatever the winding
      light[i] = 0.3 + 0.62 * Math.max(0, -0.45 * x + 0.6 * y - 0.66 * z) + 0.14 * Math.max(0, 0.8 * x - 0.2 * y - 0.5 * z)
    }
    for (let t = 0; t < idx.length; t += 3) {
      const ia = idx[t]!, ib = idx[t + 1]!, ic = idx[t + 2]!
      const ax = p[ia * 3]! * scale + ox, ay = oy - p[ia * 3 + 1]! * scale, az = p[ia * 3 + 2]!
      const bx = p[ib * 3]! * scale + ox, by = oy - p[ib * 3 + 1]! * scale, bz = p[ib * 3 + 2]!
      const dx = p[ic * 3]! * scale + ox, dy = oy - p[ic * 3 + 1]! * scale, dz = p[ic * 3 + 2]!
      const area = (bx - ax) * (dy - ay) - (dx - ax) * (by - ay)
      if (Math.abs(area) < 1e-6) continue
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, dx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, dx)))
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, dy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, dy)))
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5, py = y + 0.5
          const wb = ((px - ax) * (dy - ay) - (dx - ax) * (py - ay)) / area
          const wc = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / area
          const wa = 1 - wb - wc
          if (wa < -1e-4 || wb < -1e-4 || wc < -1e-4) continue
          const z = wa * az + wb * bz + wc * dz, at = y * W + x
          if (z >= zbuf[at]!) continue
          zbuf[at] = z
          shade[at] = wa * light[ia]! + wb * light[ib]! + wc * light[ic]!
        }
      }
    }
  })

  // Average the 2×2 samples; grey + alpha.
  const raw = Buffer.alloc((width * 2 + 1) * height)
  for (let y = 0; y < height; y++) {
    const line = y * (width * 2 + 1)
    raw[line] = 1 // “Sub” filter: neighbouring pixels are alike, compresses better
    let pg = 0, pa = 0
    for (let x = 0; x < width; x++) {
      let sum = 0, hits = 0
      for (let s = 0; s < SS * SS; s++) {
        const at = (y * SS + (s >> 1)) * W + x * SS + (s & 1)
        if (zbuf[at]! < Infinity) { sum += shade[at]!; hits++ }
      }
      const g = hits ? Math.min(255, Math.round((sum / hits) * 235)) : 0, a = Math.round((hits / (SS * SS)) * 255)
      raw[line + 1 + x * 2] = (g - pg) & 255
      raw[line + 2 + x * 2] = (a - pa) & 255
      pg = g; pa = a
    }
  }
  return encodePng(raw, width, height)
}

function encodePng(raw: Buffer, width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, "latin1")
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head[8] = 8 // bits
  head[9] = 4 // grey + alpha
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 7 })), chunk("IEND", Buffer.alloc(0))])
}
