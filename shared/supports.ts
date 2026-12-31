/**
 * Supported versions: the same parts again, with supports or already sliced
 * for a resin printer. They can go when every one of them has its bare part.
 */
export interface SupportFile { rel_path: string; size: number }

const MESH = /\.(stl|obj|3mf)$/i
const SLICED = /\.(lys|lyt|chitubox|ctb|cbddlp|photon|pws|pwmx|goo|sl1)$/i
const START = "(?<![a-z])"
const BARE = new RegExp(`${START}(?:un|non?|not|without|w/?o|sans)[\\s_-]*(?:pre)?[\\s_-]*sup+(?:ort\\w*)?(?![a-z])`, "gi")
const SURE = /pre[\s_-]*sup+(?:ort\w*)?|(?<![a-z])psup(?![a-z])/i
// “wheel_support.stl” is a part: a file must say “supported”, a folder may be named “Supports”.
const FILE = new RegExp(`${START}(?:supported|sup|ps)(?![a-z])`, "i")
const FOLDER = new RegExp(`${START}(?:supported|supports|sup|ps)(?![a-z])|^support$`, "i")

/** true: supported; false: said to be bare; null: nothing said. The closest name to the file decides. */
export function saysSupported(rel: string): boolean | null {
  const names = rel.split(/[\\/]/).reverse()
  for (const [i, raw] of names.entries()) {
    const name = i ? raw : raw.replace(/\.[a-z0-9]{2,8}$/i, "")
    const rest = name.replace(BARE, " ")
    if (rest !== name && !SURE.test(rest)) return false
    if (SURE.test(rest) || (i ? FOLDER : FILE).test(rest)) return true
  }
  return null
}

const NOISE = /pre-?sup\w*|sup+(?:ort)?(?:s|ed)?|hollow(?:ed)?|solid|stl|lys|chitubox|(?<![a-z])ps(?![a-z])|\d+mm|repaired|(?<![a-z])nom(?![a-z])/gi
const part = (rel: string) => rel.split(/[\\/]/).at(-1)!.replace(/\.\w+$/, "").toLowerCase().replace(/[_-]+/g, " ").replace(NOISE, "").replace(/[^a-z0-9]/g, "")

/** The supported files a model can do without. Empty when they are all it has, or half of it. */
export function spareSupports<T extends SupportFile>(files: T[]): T[] {
  const supported: T[] = [], bare = new Set<string>()
  for (const f of files) {
    const mesh = MESH.test(f.rel_path)
    if (!mesh && !SLICED.test(f.rel_path)) continue
    if (saysSupported(f.rel_path)) supported.push(f)
    else if (mesh) bare.add(part(f.rel_path))
  }
  if (!supported.length || !bare.size) return []
  const known = [...bare].filter((b) => b.length > 3)
  const has = (rel: string) => { const p = part(rel); return !p || bare.has(p) || known.some((b) => p.includes(b) || (p.length > 3 && b.includes(p))) }
  const meshes = supported.filter((f) => MESH.test(f.rel_path)), alone = new Set(meshes.filter((f) => !has(f.rel_path)))
  if (meshes.length && alone.size * 2 > meshes.length) return []
  return supported.filter((f) => !alone.has(f))
}
