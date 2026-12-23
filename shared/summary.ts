import type Database from "better-sqlite3"
import { defaultGroup, isInPlace, isUp, standBox, unionBox } from "./assembly"
import type { Part, Up } from "./assembly"
import { bboxDims, fitInPrinter } from "./geometry"
import type { Bbox } from "./geometry"

/**
 * What it takes to print a model: size, material, cost, printers. Counted on
 * the parts shown by default (no pre-supported copy, one version only).
 */
export interface PrinterFit { id: number; name: string; technology: string; fits: boolean; max_scale: number; amount: number; unit: "ml" | "g"; cost: number | null; enough: boolean | null }
export interface ModelSummary {
  parts: number
  measured: number
  in_place: boolean
  /** Size of the assembled model; null when the parts are not exported in place. */
  dims: [number, number, number] | null
  largest_part: [number, number, number] | null
  volume_cm3: number
  printers: PrinterFit[]
}

type Printer = { id: number; name: string; technology: string; volume_x: number; volume_y: number; volume_z: number }
interface Context { printers: Printer[]; margin: number; price: Record<string, number | null>; stock: Record<string, number> }

/** Average price per ml (resin) or per gram (filament) of what is in stock. */
export function summaryContext(db: Database.Database): Context {
  const rows = db.prepare(
    `SELECT p.technology, s.remaining, COALESCE(s.price_paid, p.price_ref) AS price, p.net_weight_g, p.net_volume_ml
     FROM stock_items s JOIN products p ON p.id = s.product_id WHERE COALESCE(s.archived, 0) = 0`,
  ).all() as Array<{ technology: string; remaining: number; price: number | null; net_weight_g: number | null; net_volume_ml: number | null }>
  const price: Context["price"] = {}, stock: Context["stock"] = {}
  for (const tech of ["resine", "filament"]) {
    const mine = rows.filter((r) => r.technology === tech)
    const units = mine.filter((r) => r.price && r.price > 0).map((r) => r.price! / Math.max((tech === "resine" ? r.net_volume_ml : r.net_weight_g) ?? 1000, 1))
    price[tech] = units.length ? units.reduce((a, b) => a + b, 0) / units.length : null
    stock[tech] = mine.reduce((n, r) => n + Math.max(r.remaining, 0), 0)
  }
  const margin = Number((db.prepare("SELECT value FROM settings WHERE key = 'resin_margin'").get() as { value: string } | undefined)?.value ?? 0.2)
  return {
    printers: db.prepare("SELECT id, name, technology, volume_x, volume_y, volume_z FROM printers ORDER BY name").all() as Printer[],
    margin: Number.isFinite(margin) ? margin : 0.2,
    price,
    stock,
  }
}

/** The way the model stands: the hand-made choice, else what the robot found, else Z. */
export function modelUp(db: Database.Database, modelId: number): Up {
  const { up } = (db.prepare("SELECT COALESCE(up_manual, up) AS up FROM models WHERE id = ?").get(modelId) ?? {}) as { up?: string }
  return isUp(up) ? up : "z"
}

export function summarize(db: Database.Database, modelId: number, context = summaryContext(db)): ModelSummary {
  const rows = db.prepare(
    `SELECT f.id, f.rel_path, f.bbox_json, f.volume_mm3, v.name AS variant FROM model_files f LEFT JOIN variants v ON v.id = f.variant_id
     WHERE f.model_id = ? AND f.ext IN ('.stl', '.obj', '.3mf')`,
  ).all(modelId) as Array<{ id: number; rel_path: string; bbox_json: string | null; volume_mm3: number | null; variant: string | null }>
  const up = modelUp(db, modelId)
  const { files } = defaultGroup(rows.map((r) => ({ ...r, hasMesh: true, bbox: r.bbox_json ? (JSON.parse(r.bbox_json).bbox as Bbox) : null })))
  const measured = files.filter((f) => f.bbox)
  const parts: Part[] = measured.map((f) => ({ id: f.id, bbox: standBox(up, f.bbox!) }))
  const inPlace = parts.length > 0 && parts.length === files.length && isInPlace(measured.map((f) => ({ id: f.id, bbox: f.bbox! })))
  const volume = measured.reduce((n, f) => n + (f.volume_mm3 ?? 0), 0) / 1000
  const reach = (p: Part) => Math.max(...bboxDims(p.bbox))
  const largest = parts.length ? parts.reduce((a, b) => (reach(b) > reach(a) ? b : a)) : null

  return {
    parts: files.length,
    measured: measured.length,
    in_place: inPlace,
    dims: inPlace ? bboxDims(unionBox(parts.map((p) => p.bbox))) : null,
    largest_part: largest ? bboxDims(largest.bbox) : null,
    volume_cm3: Math.round(volume * 10) / 10,
    printers: parts.length === 0 ? [] : context.printers.map((p) => {
      const scale = Math.min(...parts.map((part) => fitInPrinter(part.bbox, p.volume_x, p.volume_y, p.volume_z).maxScale))
      const resin = p.technology === "resine"
      const kind = resin ? "resine" : "filament"
      const amount = Math.round(resin ? volume * (1 + context.margin) : volume * 1.24)
      const unit = context.price[kind]
      return {
        id: p.id, name: p.name, technology: p.technology, fits: scale >= 1, max_scale: scale, amount, unit: resin ? "ml" : "g",
        cost: unit == null ? null : Math.round(amount * unit * 100) / 100,
        enough: context.stock[kind] ? context.stock[kind]! >= amount : null,
      }
    }),
  }
}
