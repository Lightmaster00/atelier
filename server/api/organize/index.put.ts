import { getDb, setSetting } from "~~/shared/db"

export default defineEventHandler(async (event) => {
  const { mode } = (await readBody<{ mode?: string }>(event)) ?? {}
  if (mode !== "off" && mode !== "auto") throw createError({ statusCode: 400, statusMessage: "unknown mode" })
  setSetting(getDb(), "organize_mode", mode)
  return { ok: true }
})
