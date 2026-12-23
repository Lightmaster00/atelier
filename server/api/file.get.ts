import { createReadStream, existsSync, statSync } from "node:fs"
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
  if (!existsSync(abs) || !statSync(abs).isFile()) {
    throw createError({ statusCode: 404, statusMessage: "fichier introuvable" })
  }

  const ext = path.extname(abs).toLowerCase()
  setResponseHeader(event, "content-type", MIME[ext] ?? "application/octet-stream")
  // Images display inline; everything else downloads.
  if (!MIME[ext]?.startsWith("image/")) {
    setResponseHeader(event, "content-disposition", contentDisposition(path.basename(abs)))
  }
  return sendStream(event, createReadStream(abs))
})