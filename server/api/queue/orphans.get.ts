import { getDb } from "~~/shared/db"

/** `.meta3d.json` orphelins recensés par la réconciliation (dossiers déplacés/supprimés). */
export default defineEventHandler(() => {
  return getDb().prepare("SELECT * FROM meta_orphans ORDER BY detected_at DESC").all()
})