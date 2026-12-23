import type { Bbox } from "./geometry"

/**
 * How the parts of a model go together. Pure functions, used by the robot
 * (pictures), the API (sizes) and the browser (assembled view).
 */
export interface Part { id: number; bbox: Bbox }
export interface GroupFile { id: number; variant: string | null; hasMesh: boolean }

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
 * Files to show first: everything, minus pre-supported copies; when folders
 * are alternative versions, only the most complete one.
 */
export function defaultGroup<T extends GroupFile>(files: T[]): { variant: string | null; files: T[] } {
  const meshes = files.filter((f) => f.hasMesh)
  const raw = meshes.filter((f) => !isSupportedFolder(f.variant))
  const pool = raw.length ? raw : meshes
  const groups = new Map<string, T[]>()
  for (const f of pool) groups.set(f.variant ?? ROOT, [...(groups.get(f.variant ?? ROOT) ?? []), f])
  const alternatives = [...groups.keys()].filter(isAlternative)
  if (groups.size > 1 && alternatives.length > 0) {
    const [variant, best] = [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0]!
    return { variant, files: best }
  }
  return { variant: null, files: pool }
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
 * all centred on the same point.
 */
export function isInPlace(parts: Part[]): boolean {
  if (parts.length < 2) return true
  const sizes = parts.map((p) => size(p.bbox))
  const all = size(unionBox(parts.map((p) => p.bbox)))
  const reach = Math.max(...all)
  if (!(reach > 0)) return false
  const near = reach * 0.02

  const floor = Math.min(...parts.map((p) => p.bbox.min[2]))
  const onPlate = parts.filter((p) => Math.abs(p.bbox.min[2] - floor) <= near).length
  if (onPlate / parts.length > 0.7) return false

  const centre = (p: Part, a: number) => (p.bbox.min[a]! + p.bbox.max[a]!) / 2
  const spread = [0, 1, 2].map((a) => Math.max(...parts.map((p) => centre(p, a))) - Math.min(...parts.map((p) => centre(p, a))))
  const typical = sizes.map((s) => Math.max(...s)).sort((a, b) => a - b)[Math.floor(parts.length / 2)]!
  if (Math.max(...spread) < typical * 0.1) return false // all exported around the origin

  // Most parts must form one connected group.
  const start = sizes.reduce((best, s, i) => (s[0]! * s[1]! * s[2]! > sizes[best]![0]! * sizes[best]![1]! * sizes[best]![2]! ? i : best), 0)
  const linked = new Set([start])
  const todo = [start]
  while (todo.length) {
    const a = parts[todo.pop()!]!.bbox
    parts.forEach((p, i) => {
      if (linked.has(i)) return
      const touch = [0, 1, 2].every((k) => a.min[k]! - near <= p.bbox.max[k]! && p.bbox.min[k]! - near <= a.max[k]!)
      if (touch) { linked.add(i); todo.push(i) }
    })
  }
  return linked.size / parts.length >= 0.8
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
