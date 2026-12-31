import { existsSync, writeFileSync } from "node:fs"
import path from "node:path"
import sharp from "sharp"
import { getDb } from "~~/shared/db"
import { handOver } from "../../../../robot/owner"
import { scanOne } from "../../../../robot/inventory"

const EXTS: Record<string, string> = { jpeg: ".jpg", png: ".png", webp: ".webp" }
const MAX = 25_000_000

/** Adds a photo to the folder of the model. Nothing is ever overwritten. */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  if (Number(getRequestHeader(event, "content-length") ?? 0) > MAX) throw createError({ statusCode: 413, statusMessage: "photo too large" })
  const m = getDb().prepare("SELECT path FROM models WHERE id = ? AND missing_since IS NULL").get(id) as { path: string } | undefined
  if (!m || !existsSync(m.path)) throw createError({ statusCode: 404, statusMessage: "model not found" })
  const data = (await readMultipartFormData(event))?.find((p) => p.name === "photo" && p.filename)?.data
  if (!data?.length) throw createError({ statusCode: 400, statusMessage: "no photo" })
  // What the file is, not what its name says.
  const ext = EXTS[(await sharp(data).metadata().catch(() => null))?.format ?? ""]
  if (!ext) throw createError({ statusCode: 400, statusMessage: "JPEG, PNG or WebP only" })
  let n = 1, file = path.join(m.path, `photo${ext}`)
  while (existsSync(file)) file = path.join(m.path, `photo_${++n}${ext}`)
  writeFileSync(file, data, { flag: "wx" })
  handOver(m.path, true)
  scanOne(m.path)
  return { ok: true }
})
