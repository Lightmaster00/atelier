import { getDb } from "~~/shared/db"
import { asideFolders, askFor } from "~~/shared/chores"

/** Work for the robot: open archives, take supported versions out, empty a folder of things set aside. */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ kind?: unknown; ids?: unknown; folder?: unknown; confirm?: unknown }>(event)
  const db = getDb()
  const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.filter((n): n is number => Number.isInteger(n)))].slice(0, 10_000) : []
  if (body?.kind === "open" && ids.length) return { ok: true, chores: ids.map((id) => askFor(db, "open", { id })) }
  if (body?.kind === "supports" && ids.length) return { ok: true, chores: [askFor(db, "supports", { ids })] }
  // Nothing comes back from here: the name of the folder is asked twice.
  if (body?.kind === "empty" && typeof body.folder === "string" && body.confirm === body.folder && asideFolders().includes(body.folder)) {
    return { ok: true, chores: [askFor(db, "empty", { folder: body.folder })] }
  }
  throw createError({ statusCode: 400, statusMessage: "unknown request" })
})
