import { getDb } from "~~/shared/db"
import { findDuplicates, findLicenseIssues, suggestCreators } from "~~/shared/cleanup"

/** Everything the “To clean up” page shows. Read-only. */
export default defineEventHandler(() => {
  const db = getDb()
  const creators = suggestCreators(db)
  return {
    duplicates: findDuplicates(db),
    creators: creators.suggestions,
    unknown_creators: creators.unknown,
    licenses: findLicenseIssues(db),
    without_license: (db.prepare("SELECT COUNT(*) AS n FROM models WHERE missing_since IS NULL AND held = 0 AND (license IS NULL OR license = '')").get() as { n: number }).n,
  }
})
