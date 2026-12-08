import { getDb, getSetting } from "~~/shared/db"
import { fitInPrinter } from "~~/shared/geometry"

/**
 * Estimation avant impression + « ça rentre ».
 * - Résine : volume du maillage × (1 + marge supports), temps ≈ hauteur /
 *   hauteur de couche × temps par couche — ordre de grandeur (« ~ »), les
 *   remontées MSLA ne sont pas modélisées.
 * - FDM : poids = volume × densité ; le temps réclamerait OrcaSlicer CLI
 *   (conteneur optionnel, hors périmètre ici) — estimation réduite au volume
 *   et au poids, comme prévu par la conception.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ modelId: number; fileIds: number[]; printerId: number; presetId?: number; stockItemId?: number }>(event)
  if (!body.modelId || !body.fileIds?.length || !body.printerId) {
    throw createError({ statusCode: 400, statusMessage: "modelId, fileIds et printerId requis" })
  }
  const db = getDb()

  const printer = db.prepare("SELECT * FROM printers WHERE id = ?").get(body.printerId) as
    | { id: number; name: string; technology: string; volume_x: number; volume_y: number; volume_z: number }
    | undefined
  if (!printer) throw createError({ statusCode: 404, statusMessage: "imprimante introuvable" })

  const preset = body.presetId
    ? (db.prepare("SELECT * FROM presets WHERE id = ?").get(body.presetId) as { settings_json: string } | undefined)
    : undefined
  const settings = preset ? JSON.parse(preset.settings_json || "{}") : {}

  const files = db
    .prepare(`SELECT f.*, m.path AS model_path FROM model_files f JOIN models m ON m.id = f.model_id WHERE f.model_id = ? AND f.is_image = 0`)
    .all(body.modelId) as Array<Record<string, unknown>>

  const selected = files.filter((f) => body.fileIds.includes(f.id as number))
  const results: Array<{ fileId: number; relPath: string; dims: number[] | null; fit: string; maxScale: number | null }> = []

  let totalVolumeMm3 = 0
  let maxHeight = 0
  for (const f of selected) {
    if (!f.bbox_json) {
      // Géométrie non analysée (format non géré ou STL illisible).
      results.push({ fileId: f.id as number, relPath: f.rel_path as string, dims: null, fit: "inconnu", maxScale: null })
      continue
    }
    const bbox = JSON.parse(f.bbox_json as string).bbox
    const dims = [bbox.max[0] - bbox.min[0], bbox.max[1] - bbox.min[1], bbox.max[2] - bbox.min[2]]
    totalVolumeMm3 += f.volume_mm3 as number
    maxHeight = Math.max(maxHeight, dims[2])
    const fit = fitInPrinter(bbox as never, printer.volume_x, printer.volume_y, printer.volume_z)
    results.push({
      fileId: f.id as number,
      relPath: f.rel_path as string,
      dims: dims.map((d) => Math.round(d * 10) / 10),
      fit: fit.fits ? "rentre" : fit.fitsRotated ? "rentre en tournant" : "ne rentre pas",
      maxScale: fit.maxScale,
    })
  }

  const volumeCm3 = totalVolumeMm3 / 1000
  let estAmount: number | null = null // g ou ml
  let estTimeMin: number | null = null
  let unit = ""
  let note = ""

  if (printer.technology === "resine") {
    const margin = Number(getSetting(db, "resin_margin", "0.2"))
    const ml = volumeCm3 * (1 + margin)
    estAmount = Math.round(ml * 10) / 10
    unit = "ml"
    const layerHeight = Number(settings.layerHeight ?? 0.05)
    const secPerLayer = Number(settings.secPerLayer ?? 6)
    if (layerHeight > 0 && maxHeight > 0) {
      estTimeMin = Math.round(((maxHeight / layerHeight) * secPerLayer) / 60)
      note = "temps ≈ ordre de grandeur : remontées MSLA non modélisées"
    }
  } else {
    const density = Number(settings.density ?? 1.24) // PLA par défaut
    estAmount = Math.round(volumeCm3 * density)
    unit = "g"
    note = "poids estimé par volume × densité ; le temps requiert OrcaSlicer CLI (conteneur optionnel)"
  }

  // Coût + vérification de stock.
  let cost: number | null = null
  let stockWarning = false
  if (body.stockItemId) {
    const item = db
      .prepare(
        `SELECT s.remaining, s.price_paid, p.price_ref, p.net_weight_g, p.net_volume_ml, p.technology
         FROM stock_items s JOIN products p ON p.id = s.product_id WHERE s.id = ?`,
      )
      .get(body.stockItemId) as { remaining: number; price_paid: number | null; price_ref: number | null; net_weight_g: number | null; net_volume_ml: number | null; technology: string } | undefined
    if (item && estAmount != null) {
      const perUnit =
        item.technology === "filament"
          ? (item.price_paid ?? item.price_ref ?? 0) / Math.max(item.net_weight_g ?? 1000, 1) // € par g
          : (item.price_paid ?? item.price_ref ?? 0) / Math.max(item.net_volume_ml ?? 1000, 1) // € par ml
      cost = Math.round(estAmount * perUnit * 100) / 100
      if (item.remaining < estAmount) stockWarning = true
    }
  }

  return { printer: printer.name, technology: printer.technology, pieces: results, estAmount, unit, estTimeMin, cost, stockWarning, note }
})