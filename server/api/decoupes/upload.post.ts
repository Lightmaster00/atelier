import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { getDb } from "~~/shared/db"

/**
 * Sliced file coming back: drop into the watched folder (or
 * drag-and-drop here). Automatic attachment to the model thanks to
 * the id carried by the exported file name (atelier-model<id>-…).
 * Time and material are read from the header when the slicer provides them.
 */
export default defineEventHandler(async (event) => {
  const parts = await readMultipartFormData(event)
  if (!parts?.length) throw createError({ statusCode: 400, statusMessage: "aucun fichier" })

  const db = getDb()
  const decoupePath = process.env.ATELIER_DECOUPES_PATH || path.join(process.env.ATELIER_APPDATA ?? "./appdata", "decoupes")
  mkdirSync(decoupePath, { recursive: true })

  const saved: Array<{ id: number; modelId: number | null; timeMin: number | null }> = []
  for (const part of parts) {
    if (!part.filename || !part.data) continue
    // Sanitized name: no directory traversal.
    const safeName = path.basename(part.filename).replace(/[^\w.\- ]+/g, "_")
    const dest = path.join(decoupePath, `${Date.now()}-${safeName}`)
    writeFileSync(dest, part.data)

    // Rattachement : atelier-model<id>-… dans le nom.
    const modelMatch = safeName.match(/model(\d+)/i)
    const modelId = modelMatch ? Number(modelMatch[1]) : null
    const modelOk = modelId && db.prepare("SELECT id FROM models WHERE id = ?").get(modelId)

    // Best-effort read of the G-code header (time, grams).
    let timeMin: number | null = null
    let amount: number | null = null
    if (/\.gcode|\.bgcode$/i.test(safeName)) {
      const head = part.data.subarray(0, 64 * 1024).toString("utf8", 0, Math.min(part.data.length, 64 * 1024))
      timeMin = parseFloat(head.match(/;\s*(?:print_)?time[:\s]*([\d.]+)/i)?.[1] ?? "") || null
      amount = parseFloat(head.match(/;\s*(?:used[_ ]?(?:filament|material)|grams?)[:\s]*([\d.]+)/i)?.[1] ?? "") || null
    }

    const r = db
      .prepare("INSERT INTO sliced_files (model_id, path, ext, time_min, est_amount) VALUES (?, ?, ?, ?, ?)")
      .run(modelOk ? modelId : null, dest, path.extname(safeName), timeMin, amount)
    saved.push({ id: Number(r.lastInsertRowid), modelId: modelOk ? modelId : null, timeMin })
  }

  if (saved.length === 0) throw createError({ statusCode: 400, statusMessage: "aucun fichier valide" })
  return { ok: true, saved }
})