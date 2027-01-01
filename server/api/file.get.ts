import { createReadStream, statSync } from "node:fs"
import path from "node:path"
import { config } from "../../robot/config"
import { contentDisposition } from "~~/shared/content-disposition"

const MIME: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".pdf": "application/pdf",
  ".stl": "model/stl", ".3mf": "model/3mf", ".obj": "model/obj",
}

/**
 * Serves a library file (thumbnails, gallery, PDF instructions).
 * Garde-fou strict : uniquement sous ATELIER_LIBRARY_PATH.
 */
export default defineEventHandler((event) => {
  const query = getQuery(event)
  const requested = typeof query.path === "string" ? query.path : ""
  if (!requested) throw createError({ statusCode: 400, statusMessage: "path requis" })

  const root = path.resolve(process.env.ATELIER_LIBRARY_PATH ?? "")
  const abs = path.resolve(root, requested)
  const allowed = [root, config.identifyPath && path.resolve(config.identifyPath)].some((r) => r && r !== path.sep && abs.startsWith(r + path.sep))
  if (!process.env.ATELIER_LIBRARY_PATH || !allowed) {
    throw createError({ statusCode: 403, statusMessage: "path outside the library" })
  }
  const stat = statSync(abs, { throwIfNoEntry: false })
  if (!stat?.isFile()) {
    throw createError({ statusCode: 404, statusMessage: "fichier introuvable" })
  }

  // Asked again, an unchanged file is not read again.
  const tag = `"${stat.size.toString(36)}-${Math.trunc(stat.mtimeMs).toString(36)}"`
  setResponseHeader(event, "etag", tag)
  setResponseHeader(event, "cache-control", "private, max-age=3600")
  if (getRequestHeader(event, "if-none-match") === tag) {
    setResponseStatus(event, 304)
    return null
  }
  setResponseHeader(event, "content-length", stat.size)

  const ext = path.extname(abs).toLowerCase()
  setResponseHeader(event, "content-type", MIME[ext] ?? "application/octet-stream")
  // Images display inline; everything else downloads.
  setResponseHeader(event, "content-disposition", contentDisposition(path.basename(abs), MIME[ext]?.startsWith("image/") ? "inline" : "attachment"))
  return sendStream(event, createReadStream(abs))
})