/**
 * Light preview mesh, shared by the robot (writes) and the browser (reads).
 * Header 40 bytes: "ATP1", vertex count, triangle count, index size (2 or 4),
 * box min (3 floats), box size (3 floats); then positions as 16-bit steps of
 * the box, then indices.
 */
export interface PreviewMesh {
  positions: Float32Array
  indices: Uint32Array | Uint16Array
}

const MAGIC = 0x31505441 // "ATP1"
const HEADER = 40

export function encodePreview(mesh: PreviewMesh): Uint8Array {
  const vertices = mesh.positions.length / 3
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  mesh.positions.forEach((v, i) => { const a = i % 3; if (v < min[a]!) min[a] = v; if (v > max[a]!) max[a] = v })
  const size = min.map((m, a) => max[a]! - m)
  const wide = vertices > 65_535
  const indexStart = HEADER + Math.ceil((vertices * 6) / 4) * 4
  const bytes = new Uint8Array(indexStart + mesh.indices.length * (wide ? 4 : 2))
  const view = new DataView(bytes.buffer)
  view.setUint32(0, MAGIC, true)
  view.setUint32(4, vertices, true)
  view.setUint32(8, mesh.indices.length / 3, true)
  view.setUint32(12, wide ? 4 : 2, true)
  for (let a = 0; a < 3; a++) {
    view.setFloat32(16 + a * 4, min[a]!, true)
    view.setFloat32(28 + a * 4, size[a]!, true)
  }
  mesh.positions.forEach((v, i) => {
    const a = i % 3
    view.setUint16(HEADER + i * 2, size[a]! > 0 ? Math.round(((v - min[a]!) / size[a]!) * 65_535) : 0, true)
  })
  mesh.indices.forEach((v, i) => (wide ? view.setUint32(indexStart + i * 4, v, true) : view.setUint16(indexStart + i * 2, v, true)))
  return bytes
}

export function decodePreview(bytes: Uint8Array): PreviewMesh | null {
  if (bytes.byteLength < HEADER) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== MAGIC) return null
  const vertices = view.getUint32(4, true), triangles = view.getUint32(8, true), width = view.getUint32(12, true)
  const indexStart = HEADER + Math.ceil((vertices * 6) / 4) * 4
  if (bytes.byteLength !== indexStart + triangles * 3 * width) return null
  const positions = new Float32Array(vertices * 3)
  for (let i = 0; i < positions.length; i++) {
    const a = i % 3
    positions[i] = view.getFloat32(16 + a * 4, true) + (view.getUint16(HEADER + i * 2, true) / 65_535) * view.getFloat32(28 + a * 4, true)
  }
  const indices = new Uint32Array(triangles * 3)
  for (let i = 0; i < indices.length; i++) indices[i] = width === 4 ? view.getUint32(indexStart + i * 4, true) : view.getUint16(indexStart + i * 2, true)
  return { positions, indices }
}
