import { getDb, setSetting } from "~~/shared/db"
import { clearErrors } from "../../../robot/identify"
import { SOURCES } from "../../../robot/sources"

/** Mode and access keys. A key is written, never read back. An empty string removes it. */
export default defineEventHandler(async (event) => {
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const db = getDb()
  if (body.mode !== undefined) {
    if (!["off", "propose", "auto"].includes(body.mode as string)) throw createError({ statusCode: 400, statusMessage: "unknown mode" })
    setSetting(db, "identify_mode", body.mode as string)
  }
  for (const { key } of SOURCES.flatMap((s) => s.fields)) {
    const value = body[key]
    if (typeof value !== "string") continue
    if (key.endsWith("_url") && value.trim() && !/^https?:\/\/[^\s]+$/i.test(value.trim())) throw createError({ statusCode: 400, statusMessage: "invalid address" })
    setSetting(db, key, value.trim().slice(0, 500))
  }
  clearErrors(db)
  return { ok: true }
})
