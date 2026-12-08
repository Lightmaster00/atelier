import { createReadStream, existsSync } from "node:fs"
import path from "node:path"
import { getDb } from "~~/shared/db"

const MIME: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" }

/** Sert la photo d'une impression — uniquement depuis appdata/photos. */
export default defineEventHandler((event) => {
  const id = Number(getRouterParam(event, "id"))
  if (!Number.isFinite(id)) throw createError({ statusCode: 400 })
  const row = getDb().prepare("SELECT photo_path FROM prints WHERE id = ?").get(id) as
    | { photo_path: string | null }
    | undefined
  if (!row?.photo_path || !existsSync(row.photo_path)) throw createError({ statusCode: 404, statusMessage: "pas de photo" })

  const photosDir = path.resolve(path.join(process.env.ATELIER_APPDATA ?? "./appdata", "photos"))
  if (!path.resolve(row.photo_path).startsWith(photosDir + path.sep)) {
    throw createError({ statusCode: 403, statusMessage: "chemin hors appdata" })
  }

  setResponseHeader(event, "content-type", MIME[path.extname(row.photo_path).toLowerCase()] ?? "application/octet-stream")
  return sendStream(event, createReadStream(row.photo_path))
})