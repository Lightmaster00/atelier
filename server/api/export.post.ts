import { spawn } from "node:child_process"
import { createReadStream, existsSync } from "node:fs"
import path from "node:path"
import { getDb } from "~~/shared/db"
import { config } from "../../robot/config"
import { contentDisposition } from "~~/shared/content-disposition"

/**
 * Export to the slicer — nominal path: one-click download.
 * Single file → the original as-is; several parts → grouped .zip.
 * The name carries the model id (atelier-model<id>-…) pour que le
 * sliced file coming back is automatically attached to the right page.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ modelId: number; filePaths: string[] }>(event)
  if (!body.modelId || !body.filePaths?.length) throw createError({ statusCode: 400, statusMessage: "modelId et filePaths requis" })
  const db = getDb()

  const model = db.prepare("SELECT * FROM models WHERE id = ?").get(body.modelId) as { path: string; name: string } | undefined
  if (!model) throw createError({ statusCode: 404, statusMessage: "model not found" })

  const libraryRoot = process.env.ATELIER_LIBRARY_PATH ?? ""
  const absPaths: string[] = []
  for (const rel of body.filePaths) {
    const abs = path.resolve(model.path, rel)
    // Guard: only inside the model folder.
    if (!abs.startsWith(path.resolve(model.path) + path.sep)) throw createError({ statusCode: 400, statusMessage: "chemin invalide" })
    if (libraryRoot && ![libraryRoot, config.identifyPath].some((r) => r && abs.startsWith(path.resolve(r) + path.sep))) throw createError({ statusCode: 400, statusMessage: "chemin invalide" })
    if (!existsSync(abs)) throw createError({ statusCode: 404, statusMessage: `fichier introuvable : ${rel}` })
    absPaths.push(abs)
  }

  const safeName = model.name.replace(/[^\wÀ-ÿ\- ]+/g, "_").slice(0, 60)

  if (absPaths.length === 1) {
    // Fichier d'origine, sans conversion.
    const abs = absPaths[0]!
    setResponseHeader(event, "content-type", "application/octet-stream")
    setResponseHeader(event, "content-disposition", contentDisposition(`atelier-model${body.modelId}-${safeName}${path.extname(abs)}`))
    return sendStream(event, createReadStream(abs))
  }

  // Several parts: a .zip written as it is sent, folders kept (two parts may share a name) and nothing held in memory.
  const names = absPaths.map((abs) => `./${path.relative(model.path, abs)}`)
  const zip = spawn("bsdtar", ["--format", "zip", "--options", "zip:compression=store", "-cf", "-", "-C", model.path, "--", ...names], { stdio: ["ignore", "pipe", "pipe"] })
  let said = ""
  zip.stderr.on("data", (d) => { said = (said + d).slice(-500) })
  await new Promise<void>((resolve, reject) => { zip.once("spawn", resolve); zip.once("error", (err) => reject(createError({ statusCode: 500, statusMessage: `archive: ${err.message}` }))) })
  // An archive that stops half way must not pass for a whole one.
  zip.on("close", (code) => { if (code) { console.error(`[export] model ${body.modelId}: ${said}`); event.node.res.destroy() } })
  event.node.res.on("close", () => { if (zip.exitCode === null) zip.kill() })
  setResponseHeader(event, "content-type", "application/zip")
  setResponseHeader(event, "content-disposition", contentDisposition(`atelier-model${body.modelId}-${safeName}.zip`))
  return sendStream(event, zip.stdout)
})
