import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { getDb } from "~~/shared/db"

/** Photo d'une impression (V1 : « Historique d'impression avec photo »). */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  if (!Number.isFinite(id)) throw createError({ statusCode: 400 })
  const db = getDb()
  const print = db.prepare("SELECT id FROM prints WHERE id = ?").get(id)
  if (!print) throw createError({ statusCode: 404, statusMessage: "impression introuvable" })

  const parts = await readMultipartFormData(event)
  const part = parts?.find((p) => p.name === "photo" && p.data && p.filename)
  if (!part) throw createError({ statusCode: 400, statusMessage: "aucune photo (champ « photo »)" })

  const ext = path.extname(part.filename!).toLowerCase()
  if (![".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext)) {
    throw createError({ statusCode: 400, statusMessage: "format non image" })
  }

  const photosDir = path.join(process.env.ATELIER_APPDATA ?? "./appdata", "photos")
  mkdirSync(photosDir, { recursive: true })
  const dest = path.join(photosDir, `print-${id}${ext}`)
  writeFileSync(dest, part.data!)

  db.prepare("UPDATE prints SET photo_path = ? WHERE id = ?").run(dest, id)
  return { ok: true }
})