import { accessSync, constants, existsSync, mkdirSync } from "node:fs"
import path from "node:path"
import { getDb } from "~~/shared/db"
import { dropFolder } from "../../../robot/drops"

/** Opens a drop. Its files follow, one PUT each, then POST …/done. */
export default defineEventHandler(async (event) => {
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const root = process.env.ATELIER_LIBRARY_PATH
  if (!root || !existsSync(root)) throw createError({ statusCode: 503, statusMessage: "library not mounted" })
  try { accessSync(path.resolve(root), constants.W_OK) } catch { throw createError({ statusCode: 503, statusMessage: "library is read-only" }) }
  const options = { name: text(body.name_as), license: text(body.license), creator: text(body.creator), split: body.split === true || undefined }
  const id = Number(getDb().prepare("INSERT INTO drops (name, status, options_json) VALUES (?, 'uploading', ?)").run(text(body.name) ?? "Model", JSON.stringify(options)).lastInsertRowid)
  mkdirSync(dropFolder(id), { recursive: true })
  // Node gives up on a request after five minutes: too short for a big file over Wi-Fi.
  const server = (event.node.req.socket as unknown as { server?: { requestTimeout?: number } }).server
  if (server) server.requestTimeout = 0
  return { id }
})
