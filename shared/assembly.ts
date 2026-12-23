import type { Bbox } from "./geometry"
import type { PreviewMesh } from "./preview-format"

/**
 * How the parts of a model go together. Pure functions, used by the robot
 * (pictures), the API (sizes) and the browser (assembled view).
 */
export interface Part { id: number; bbox: Bbox }
export interface GroupFile {
  id: number
  variant: string | null
  hasMesh: boolean
  rel_path?: string
  bbox?: Bbox | null
  volume_mm3?: number | null
}
/** Why a file is not shown at first. */
export type LeftOut = "version" | "same" | "project" | "alternative" | "apart"

const ROOT = "Racine"

/** Pre-supported folders hold the same parts a second time. */
export function isSupportedFolder(name: string | null): boolean {
  const n = name ?? ""
  return !/un[-_ ]?support|no[-_ ]?support|sans[-_ ]?support/i.test(n) && /support/i.test(n)
}

/** Folders that repeat the whole model: another scale, a solid, hollow or split version… */
function isAlternative(name: string | null): boolean {
  return /^\s*(\d+\s*[-/]\s*\d+(\s*scale)?|\d+\s*(mm|%)|sfw|nsfw|uncut|split|cut|one ?piece|full|solid|hollow(ed)?|pleine?|creux|(un|pre)?[-_ ]?supported|stl|obj|3mf|lychee|chitubox)\s*$/i.test(name ?? "")
}

/**
 * Files to show first: everything, minus what repeats the model — pre-supported
 * copies, other versions, whole-plate projects, interchangeable parts. What is
 * left out is returned with the reason, so the page can say it.
 */
export function defaultGroup<T extends GroupFile>(files: T[]): { variant: string | null; files: T[]; left: Array<{ file: T; why: LeftOut }> } {
  const meshes = files.filter((f) => f.hasMesh)
  const raw = meshes.filter((f) => !isSupportedFolder(f.variant))
  let pool = raw.length ? raw : meshes
  let variant: string | null = null
  const groups = new Map<string, T[]>()
  for (const f of pool) groups.set(f.variant ?? ROOT, [...(groups.get(f.variant ?? ROOT) ?? []), f])
  if (groups.size > 1 && [...groups.keys()].some(isAlternative)) {
    [variant, pool] = [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0]!
  }
  const kept = new Set(pool)
  const left: Array<{ file: T; why: LeftOut }> = meshes.filter((f) => !kept.has(f)).map((file) => ({ file, why: "version" }))
  const drop = (file: T, why: LeftOut) => { kept.delete(file); left.push({ file, why }) }

  // The rest needs the measures of every part.
  if (pool.length > 1 && pool.every((f) => f.bbox && f.volume_mm3)) {
    for (const f of repeats(pool)) drop(f, "same")
    for (const f of wholeProjects([...kept])) drop(f, "project")
    const parts = [...kept].map((f) => ({ id: f.id, bbox: f.bbox!, file: f }))
    if (parts.length > 1 && isInPlace(parts)) {
      for (const f of alternatives(parts.map((p) => p.file))) drop(f, "alternative")
      const rest = parts.filter((p) => kept.has(p.file))
      const main = connected(rest)
      const inside = rest.filter((p) => main.has(p.id)).map((p) => p.file)
      for (const p of rest) if (!main.has(p.id) && isOnePiece(p.file, inside)) drop(p.file, "apart")
    }
  }
  return { variant, files: pool.filter((f) => kept.has(f)), left }
}

const fileName = (f: GroupFile) => (f.rel_path ?? "").split("/").pop()!.replace(/\.[^.]+$/, "").toLowerCase()
const folder = (f: GroupFile) => (f.rel_path ?? "").split("/").slice(0, -1).join("/")
const close = (a: number, b: number, ratio: number) => Math.abs(a - b) <= Math.max(a, b) * ratio
const side = (f: GroupFile) => /(^|[^a-z])(l|left|gauche)([^a-z]|$)/i.test(f.rel_path ?? "") ? "l" : /(^|[^a-z])(r|right|droite?)([^a-z]|$)/i.test(f.rel_path ?? "") ? "r" : ""

/** The same part again in another folder (“Monocolor” and “Multicolor”…). */
function repeats<T extends GroupFile>(files: T[]): T[] {
  const kept: T[] = [], out: T[] = []
  // Plain meshes first: a repeated 3MF gives way to the STL.
  for (const f of [...files].sort((a, b) => Number(/\.3mf$/i.test(a.rel_path ?? "")) - Number(/\.3mf$/i.test(b.rel_path ?? "")))) {
    const s = size(f.bbox!)
    const twin = kept.some((k) => folder(k) !== folder(f) && side(k) === side(f) && close(k.volume_mm3!, f.volume_mm3!, 0.001) && size(k.bbox!).every((v, a) => Math.abs(v - s[a]!) <= 0.1))
    ;(twin ? out : kept).push(f)
  }
  return out
}

/** Files holding all the others at once: slicer projects (one or several copies), one-piece versions. */
function wholeProjects<T extends GroupFile>(files: T[]): T[] {
  const is3mf = (f: T) => /\.3mf$/i.test(f.rel_path ?? "")
  const out: T[] = []
  for (const f of [...files].sort((a, b) => b.volume_mm3! - a.volume_mm3!)) {
    const others = files.filter((o) => o !== f && !out.includes(o))
    // A project repeats the plain meshes; a plain mesh never gives way to a project.
    const parts = !is3mf(f) || others.some((o) => !is3mf(o)) ? others.filter((o) => !is3mf(o)) : others
    if (parts.length < 2) continue
    const copies = f.volume_mm3! / parts.reduce((n, o) => n + o.volume_mm3!, 0)
    const whole = Math.round(copies)
    if (whole >= 1 && whole <= (is3mf(f) ? 12 : 1) && Math.abs(copies - whole) <= 0.015 * whole) out.push(f)
  }
  return out
}

const words = (f: GroupFile) => fileName(f).split(/[^a-z]+/).filter((w) => w.length > 2).map((w) => w.replace(/s$/, ""))

/** Is this lone part the one-piece version of parts of the model? Same words in the names and same volume in all. */
function isOnePiece<T extends GroupFile>(file: T, parts: T[]): boolean {
  const same = parts.filter((p) => words(p).some((w) => words(file).includes(w)))
  return same.length > 1 && close(same.reduce((n, p) => n + p.volume_mm3!, 0), file.volume_mm3!, 0.03)
}

/** Interchangeable parts, exported at the same place: “base” and “base_v2”, “helmet” and “headnohelmet”. */
function alternatives<T extends GroupFile>(files: T[]): T[] {
  const version = (f: T) => Number(/(?:^|[^a-z])v(\d+)$/.exec(fileName(f))?.[1] ?? 1)
  const kept: T[] = [], out: T[] = []
  for (const f of [...files].sort((a, b) => version(b) - version(a))) {
    const same = kept.some((k) => {
      if (side(k) !== side(f)) return false
      const [a, b] = [k.bbox!, f.bbox!]
      const common = [0, 1, 2].reduce((n, i) => n * Math.max(0, Math.min(a.max[i]!, b.max[i]!) - Math.max(a.min[i]!, b.min[i]!)), 1)
      const box = (x: Bbox) => size(x).reduce((n, v) => n * v, 1)
      const overlap = common / (box(a) + box(b) - common)
      if (Math.min(k.volume_mm3!, f.volume_mm3!) < 0.5 * Math.max(k.volume_mm3!, f.volume_mm3!)) return false
      const [x, y] = [fileName(k), fileName(f)]
      return (overlap > 0.9 && words(k).some((w) => words(f).includes(w))) || (overlap > 0.5 && Math.min(x.length, y.length) > 3 && (x.includes(y) || y.includes(x)))
    })
    ;(same ? out : kept).push(f)
  }
  return out
}

/** Which way the model stands. Many sculpting programs export with Y up; slicers want Z. */
export const UPS = ["z", "y", "-y", "-z", "x", "-x"] as const
export type Up = (typeof UPS)[number]
export const isUp = (v: unknown): v is Up => UPS.includes(v as Up)

/** Turns a point so that the model stands on Z (rotations only: never mirrored). */
export function stand(up: Up, x: number, y: number, z: number): [number, number, number] {
  switch (up) {
    case "y": return [x, -z, y]
    case "-y": return [x, z, -y]
    case "-z": return [x, -y, -z]
    case "x": return [-z, y, x]
    case "-x": return [z, y, -x]
    default: return [x, y, z]
  }
}
export function standBox(up: Up, b: Bbox): Bbox {
  const p = stand(up, ...b.min), q = stand(up, ...b.max)
  return { min: [0, 1, 2].map((a) => Math.min(p[a]!, q[a]!)) as Bbox["min"], max: [0, 1, 2].map((a) => Math.max(p[a]!, q[a]!)) as Bbox["max"] }
}

/**
 * Finds what the model stands on: the flat area at the bottom along Y is
 * compared with the one along Z. In doubt, Z.
 */
export function detectUp(parts: Array<{ bbox: Bbox; mesh: PreviewMesh }>, inPlace: boolean): Up {
  if (parts.length === 0) return "z"
  const all = unionBox(parts.map((p) => p.bbox))
  const flat = (axis: 1 | 2) => {
    const other = axis === 1 ? 2 : 1
    let area = 0
    for (const { bbox, mesh } of parts) {
      const from = inPlace ? all : bbox
      const limit = from.min[axis]! + (from.max[axis]! - from.min[axis]!) * 0.015
      const { positions: p, indices: q } = mesh
      for (let t = 0; t < q.length; t += 3) {
        const a = q[t]! * 3, b = q[t + 1]! * 3, c = q[t + 2]! * 3
        if (p[a + axis]! > limit || p[b + axis]! > limit || p[c + axis]! > limit) continue
        area += Math.abs((p[b]! - p[a]!) * (p[c + other]! - p[a + other]!) - (p[c]! - p[a]!) * (p[b + other]! - p[a + other]!)) / 2
      }
    }
    return area
  }
  const y = flat(1), z = flat(2), s = size(all)
  return y > z * 2 && y > s[0]! * s[2]! * (inPlace ? 0.04 : 0.004) ? "y" : "z"
}

const size = (b: Bbox) => [0, 1, 2].map((a) => b.max[a]! - b.min[a]!)

export function unionBox(boxes: Bbox[]): Bbox {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const b of boxes) for (let a = 0; a < 3; a++) {
    min[a] = Math.min(min[a]!, b.min[a]!)
    max[a] = Math.max(max[a]!, b.max[a]!)
  }
  return { min, max }
}

/**
 * Were the parts exported in place? In place, they touch each other and sit at
 * different heights. Laid out for printing, they all rest on the plate or are
 * all centred on the same point. Takes the boxes as they are in the files.
 */
export function isInPlace(parts: Part[]): boolean {
  if (parts.length < 2) return true
  const sizes = parts.map((p) => size(p.bbox))
  const all = size(unionBox(parts.map((p) => p.bbox)))
  const reach = Math.max(...all)
  if (!(reach > 0)) return false
  const near = reach * TOUCH

  const centre = (p: Part, a: number) => (p.bbox.min[a]! + p.bbox.max[a]!) / 2
  const spread = [0, 1, 2].map((a) => Math.max(...parts.map((p) => centre(p, a))) - Math.min(...parts.map((p) => centre(p, a))))
  const typical = sizes.map((s) => Math.max(...s)).sort((a, b) => a - b)[Math.floor(parts.length / 2)]!
  if (Math.max(...spread) < typical * 0.1) return false // all exported around the origin

  // The level most parts rest on: one badly placed part does not hide the plate.
  const sameFloor = (axis: 1 | 2) => {
    const share = Math.max(...parts.map((f) => parts.filter((p) => Math.abs(p.bbox.min[axis] - f.bbox.min[axis]) <= near / 4).length)) / parts.length
    return share > (parts.length > 4 ? 0.6 : 0.7)
  }
  if (sameFloor(2)) return false
  // Same along Y, for models lying down. Parts of a figure can share a side by
  // chance: they then overlap, which parts on a plate do not.
  if (sameFloor(1)) {
    if (Math.max(spread[0]!, spread[2]!) < typical * 0.1) return false
    const crossing = parts.filter((p) => parts.some((q) => q !== p && [0, 1, 2].every((a) => Math.min(p.bbox.max[a]!, q.bbox.max[a]!) - Math.max(p.bbox.min[a]!, q.bbox.min[a]!) > near)))
    if (crossing.length / parts.length < 0.5) return false
  }

  // Most parts must form one connected group.
  return connected(parts).size / parts.length >= 0.8
}

const TOUCH = 0.02 // of the whole size: parts are cut with some play

/** Ids of the largest group of parts touching each other, directly or through others. */
function connected(parts: Part[]): Set<number> {
  const near = Math.max(...size(unionBox(parts.map((p) => p.bbox)))) * TOUCH
  const seen = new Set<number>()
  let main = new Set<number>()
  for (const start of parts) {
    if (seen.has(start.id)) continue
    const linked = new Set([start.id])
    const todo = [start]
    while (todo.length) {
      const a = todo.pop()!.bbox
      for (const p of parts) {
        if (linked.has(p.id)) continue
        if ([0, 1, 2].every((k) => a.min[k]! - near <= p.bbox.max[k]! && p.bbox.min[k]! - near <= a.max[k]!)) { linked.add(p.id); todo.push(p) }
      }
    }
    for (const id of linked) seen.add(id)
    if (linked.size > main.size) main = linked
  }
  return main
}

export type Offsets = Map<number, [number, number, number]>

/** Lays the parts side by side on the ground, tallest rows first. */
export function layOut(parts: Part[]): Offsets {
  const items = parts.map((p) => ({ p, s: size(p.bbox) })).sort((a, b) => b.s[1]! - a.s[1]!)
  const gap = Math.max(...items.map((i) => Math.max(i.s[0]!, i.s[1]!)), 1) * 0.12
  const area = items.reduce((n, i) => n + (i.s[0]! + gap) * (i.s[1]! + gap), 0)
  const width = Math.max(Math.sqrt(area * 1.5), ...items.map((i) => i.s[0]!))
  const out: Offsets = new Map()
  let x = 0, y = 0, row = 0
  for (const { p, s } of items) {
    if (x > 0 && x + s[0]! > width) { x = 0; y += row + gap; row = 0 }
    out.set(p.id, [x - p.bbox.min[0], y - p.bbox.min[1], -p.bbox.min[2]])
    x += s[0]! + gap
    row = Math.max(row, s[1]!)
  }
  return out
}

export function arrange(parts: Part[], assembled: boolean): Offsets {
  return assembled ? new Map(parts.map((p) => [p.id, [0, 0, 0]])) : layOut(parts)
}
