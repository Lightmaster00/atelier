import { getDb } from "~~/shared/db"

/** Orphan `.meta3d.json` files found by reconciliation (folders moved/deleted). */
export default defineEventHandler(() => {
  return getDb().prepare("SELECT * FROM meta_orphans ORDER BY detected_at DESC").all()
})