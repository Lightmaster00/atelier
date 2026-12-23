import { getDb } from "~~/shared/db"

/** Guided-setup state: library mounted? scanned? first printer? */
export default defineEventHandler(() => {
  const db = getDb()
  const models = (db.prepare("SELECT COUNT(*) AS n FROM models WHERE missing_since IS NULL").get() as { n: number }).n
  const printers = (db.prepare("SELECT COUNT(*) AS n FROM printers").get() as { n: number }).n
  const lastScan = db.prepare("SELECT value FROM scan_state WHERE key = 'last_full_scan'").get() as
    | { value: string }
    | undefined
  return {
    library_configured: Boolean(process.env.ATELIER_LIBRARY_PATH),
    models_count: models,
    printers_count: printers,
    last_scan: lastScan?.value ?? null,
  }
})