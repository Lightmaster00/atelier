import { getDb } from "~~/shared/db"

/** Ajoute une imprimante : nom, technologie (fdm/resine), volume, slicer. */
export default defineEventHandler(async (event) => {
  const body = await readBody<{
    name: string; technology: string; volume_x: number; volume_y: number; volume_z: number; slicer?: string; notes?: string
  }>(event)
  if (!body.name || !["fdm", "resine"].includes(body.technology)) {
    throw createError({ statusCode: 400, statusMessage: "nom et technologie (fdm|resine) requis" })
  }
  const db = getDb()
  const result = db
    .prepare("INSERT INTO printers (name, technology, volume_x, volume_y, volume_z, slicer, notes) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(body.name, body.technology, body.volume_x, body.volume_y, body.volume_z, body.slicer ?? null, body.notes ?? null)
  return { ok: true, id: Number(result.lastInsertRowid) }
})