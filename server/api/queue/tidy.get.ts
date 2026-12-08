import { getDb } from "~~/shared/db"

/** File « À ranger » : propositions préremplies en attente de validation. */
export default defineEventHandler(() => {
  const db = getDb()
  return db
    .prepare("SELECT * FROM tidy_queue ORDER BY created_at DESC LIMIT 200")
    .all()
    .map((row: Record<string, unknown>) => ({ ...row, proposed: JSON.parse((row.proposed_json as string) || "{}") }))
})