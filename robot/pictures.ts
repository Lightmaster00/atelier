import sharp from "sharp"

/**
 * Is it the same photo? Shops, packs and search engines resize, recompress and
 * crop to a square, so two outlines are kept: the whole picture and its middle.
 */
export interface Print { bits: Uint8Array; grey: Float32Array }
const W = 16

async function outline(img: sharp.Sharp): Promise<Print | null> {
  const small = await img.clone().greyscale().resize(W + 1, W, { fit: "fill" }).raw().toBuffer()
  const bits = new Uint8Array(W * W)
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) bits[y * W + x] = small[y * (W + 1) + x]! > small[y * (W + 1) + x + 1]! ? 1 : 0
  const raw = await img.clone().greyscale().resize(32, 32, { fit: "fill" }).raw().toBuffer()
  const mean = raw.reduce((a, b) => a + b, 0) / raw.length
  const spread = Math.sqrt(raw.reduce((a, b) => a + (b - mean) ** 2, 0) / raw.length)
  if (spread < 8) return null // a plain colour looks like any other
  return { bits, grey: Float32Array.from(raw, (v) => (v - mean) / spread) }
}

export async function prints(input: string | Buffer): Promise<Print[]> {
  try {
    const flat = await sharp(input, { failOn: "none", limitInputPixels: 120_000_000 }).rotate().resize(512, 512, { fit: "inside" }).flatten({ background: "#fff" }).png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true })
    const { width, height } = flat.info, side = Math.min(width, height)
    const whole = sharp(flat.data)
    const all = [await outline(whole)]
    if (Math.max(width, height) > side * 1.08) all.push(await outline(sharp(flat.data).extract({ left: (width - side) >> 1, top: (height - side) >> 1, width: side, height: side })))
    return all.filter((p): p is Print => !!p)
  } catch {
    return []
  }
}

export function alike(a: Print, b: Print): boolean {
  let apart = 0, together = 0
  for (let i = 0; i < a.bits.length; i++) if (a.bits[i] !== b.bits[i]) apart++
  if (apart > 48) return false
  for (let i = 0; i < a.grey.length; i++) together += a.grey[i]! * b.grey[i]!
  return together / a.grey.length > 0.94
}
export const samePhoto = (a: Print[], b: Print[]) => a.some((x) => b.some((y) => alike(x, y)))
