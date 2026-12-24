import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs"
import path from "node:path"
import { pipeline } from "node:stream/promises"
import { dropFolder } from "../../../../robot/drops"

/** One file of a drop, sent as it is: `?path=folder/part.stl`. Written to the disk while it arrives. */
export default defineEventHandler(async (event) => {
  const drop = dropOf(event, "uploading")
  const rel = dropPath(getQuery(event).path)
  if (!rel) throw createError({ statusCode: 400, statusMessage: "invalid path" })
  const dir = dropFolder(drop.id), target = path.join(dir, rel), partial = `${target}.sending`
  if (existsSync(target)) throw createError({ statusCode: 409, statusMessage: "file already sent" })
  mkdirSync(path.dirname(target), { recursive: true })
  try {
    await pipeline(event.node.req, createWriteStream(partial))
    const expected = Number(getRequestHeader(event, "content-length"))
    const size = statSync(partial).size
    if (Number.isFinite(expected) && expected !== size) throw new Error("incomplete file")
    renameSync(partial, target)
    return { ok: true, size }
  } catch (err) {
    rmSync(partial, { force: true })
    throw createError({ statusCode: (err as NodeJS.ErrnoException).code === "ENOSPC" ? 507 : 400, statusMessage: (err as NodeJS.ErrnoException).code === "ENOSPC" ? "disk full" : "incomplete file" })
  }
})
