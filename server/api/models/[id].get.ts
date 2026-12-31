import { getDb } from "~~/shared/db"
import { getTags, lacks } from "~~/shared/library"
import { photoJob } from "~~/shared/photos"
import { modelUp, summarize } from "~~/shared/summary"

/** Model page: metadata, variants, files (with dimensions), history. */
export default defineEventHandler((event) => {
  const id = Number(getRouterParam(event, "id"))
  if (!Number.isFinite(id)) throw createError({ statusCode: 400, statusMessage: "id invalide" })
  const db = getDb()

  const model = db.prepare("SELECT * FROM models WHERE id = ?").get(id)
  if (!model) throw createError({ statusCode: 404, statusMessage: "model not found" })

  const variants = db.prepare("SELECT * FROM variants WHERE model_id = ? ORDER BY name").all(id)
  const files = db.prepare(
    `SELECT f.*, v.name AS variant_name FROM model_files f
     LEFT JOIN variants v ON v.id = f.variant_id
     WHERE f.model_id = ? ORDER BY f.is_image, f.rel_path`,
  ).all(id)

  // Dimensions read from the stored bounding box.
  const filesWithDims = (files as Array<Record<string, unknown>>).map((f) => {
    let dims: [number, number, number] | null = null
    if (f.bbox_json) {
      try {
        const b = JSON.parse(f.bbox_json as string).bbox
        dims = [
          Math.round((b.max[0] - b.min[0]) * 10) / 10,
          Math.round((b.max[1] - b.min[1]) * 10) / 10,
          Math.round((b.max[2] - b.min[2]) * 10) / 10,
        ]
      } catch { /* ignore */ }
    }
    const { bbox_json, preview, thumb, ...rest } = f
    return { ...rest, dims, bbox: bbox_json ? JSON.parse(bbox_json as string).bbox : null, preview_url: preview ? `/api/preview/${preview}` : null, thumb_url: thumbUrl(thumb as string | null), large_url: thumbUrl(thumb as string | null, true) }
  })

  const prints = db
    .prepare(
      `SELECT p.*, pr.name AS printer_name FROM prints p
       LEFT JOIN printers pr ON pr.id = p.printer_id
       WHERE p.model_id = ? ORDER BY p.created_at DESC`,
    )
    .all(id)

  const job = photoJob(db, id)
  return { model, web_photo: job?.status === "found" && job.file ? { site: job.site, page: job.page } : null, up: modelUp(db, id), tags: getTags(db, id), lacks: lacks(model), variants, files: filesWithDims, prints, summary: summarize(db, id) }
})