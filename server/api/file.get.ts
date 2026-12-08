import { createReadStream, existsSync, statSync } from "node:fs"
import path from "node:path"

const MIME: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".pdf": "application/pdf",
  ".stl": "model/stl", ".3mf": "model/3mf", ".obj": "model/obj",
}

/**
 * Sert un fichier de la bibliothèque (vignettes, galerie, instructions PDF).
 * Garde-fou strict : uniquement sous ATELIER_LIBRARY_PATH.
 */
export default defineEventHandler((event) => {
  const query = getQuery(event)
  const requested = typeof query.path === "string" ? query.path : ""
  if (!requested) throw createError({ statusCode: 400, statusMessage: "path requis" })

  const root = path.resolve(process.env.ATELIER_LIBRARY_PATH ?? "")
  const abs = path.resolve(root, requested)
  if (!root || !abs.startsWith(root + path.sep)) {
    throw createError({ statusCode: 403, statusMessage: "chemin hors bibliothèque" })
  }
  if (!existsSync(abs) || !statSync(abs).isFile()) {
    throw createError({ statusCode: 404, statusMessage: "fichier introuvable" })
  }

  const ext = path.extname(abs).toLowerCase()
  setResponseHeader(event, "content-type", MIME[ext] ?? "application/octet-stream")
  // Les images s'affichent en ligne ; le reste se télécharge.
  if (!MIME[ext]?.startsWith("image/")) {
    setResponseHeader(event, "content-disposition", `attachment; filename="${path.basename(abs)}"`)
  }
  return sendStream(event, createReadStream(abs))
})