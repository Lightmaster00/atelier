import { createReadStream, readFileSync, existsSync } from "node:fs"
import path from "node:path"
import AdmZip from "adm-zip"
import { getDb } from "~~/shared/db"

/**
 * Export vers le slicer — chemin nominal : téléchargement en un clic.
 * Un seul fichier → l'original tel quel ; plusieurs pièces → .zip groupé.
 * Le nom porte l'identifiant du modèle (atelier-model<id>-…) pour que le
 * fichier découpé qui revient soit rattaché automatiquement à la bonne fiche.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ modelId: number; filePaths: string[] }>(event)
  if (!body.modelId || !body.filePaths?.length) throw createError({ statusCode: 400, statusMessage: "modelId et filePaths requis" })
  const db = getDb()

  const model = db.prepare("SELECT * FROM models WHERE id = ?").get(body.modelId) as { path: string; name: string } | undefined
  if (!model) throw createError({ statusCode: 404, statusMessage: "modèle introuvable" })

  const libraryRoot = process.env.ATELIER_LIBRARY_PATH ?? ""
  const absPaths: string[] = []
  for (const rel of body.filePaths) {
    const abs = path.resolve(model.path, rel)
    // Garde-fou : uniquement dans le dossier du modèle.
    if (!abs.startsWith(path.resolve(model.path) + path.sep)) throw createError({ statusCode: 400, statusMessage: "chemin invalide" })
    if (libraryRoot && !abs.startsWith(path.resolve(libraryRoot))) throw createError({ statusCode: 400 })
    if (!existsSync(abs)) throw createError({ statusCode: 404, statusMessage: `fichier introuvable : ${rel}` })
    absPaths.push(abs)
  }

  const safeName = model.name.replace(/[^\wÀ-ÿ\- ]+/g, "_").slice(0, 60)

  if (absPaths.length === 1) {
    // Fichier d'origine, sans conversion.
    const abs = absPaths[0]
    setResponseHeader(event, "content-type", "application/octet-stream")
    setResponseHeader(event, "content-disposition", `attachment; filename="atelier-model${body.modelId}-${safeName}${path.extname(abs)}"`)
    return sendStream(event, createReadStream(abs))
  }

  // Plusieurs pièces : .zip groupé.
  const zip = new AdmZip()
  for (const abs of absPaths) zip.addLocalFile(abs)
  const buffer = zip.toBuffer()
  setResponseHeader(event, "content-type", "application/zip")
  setResponseHeader(event, "content-disposition", `attachment; filename="atelier-model${body.modelId}-${safeName}.zip"`)
  return buffer
})