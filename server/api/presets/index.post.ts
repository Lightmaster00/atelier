import { getDb } from "~~/shared/db"

/** Ajoute un préréglage d'impression pour une imprimante. */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ printer_id: number; name: string; settings?: Record<string, unknown> }>(event)
  if (!body.printer_id || !body.name) throw createError({ statusCode: 400, statusMessage: "printer_id et name requis" })
  const db = getDb()
  const result = db
    .prepare("INSERT INTO presets (printer_id, name, settings_json) VALUES (?, ?, ?)")
    .run(body.printer_id, body.name, JSON.stringify(body.settings ?? {}))
  return { ok: true, id: Number(result.lastInsertRowid) }
})