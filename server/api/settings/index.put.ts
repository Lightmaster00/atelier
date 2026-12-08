import { getDb, setSetting } from "~~/shared/db"

const ALLOWED = ["kwh_price", "resin_margin", "dry_days"]

/** Met à jour un réglage. */
export default defineEventHandler(async (event) => {
  const body = await readBody<Record<string, string>>(event)
  const db = getDb()
  for (const [key, value] of Object.entries(body)) {
    if (ALLOWED.includes(key) && typeof value === "string") setSetting(db, key, value)
  }
  return { ok: true }
})