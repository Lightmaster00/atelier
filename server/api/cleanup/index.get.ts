import { getDb } from "~~/shared/db"
import { findSupports } from "~~/shared/cleanup"
import { asideFolders, askFor, disk, measured } from "~~/shared/chores"
import { findDuplicates, findLicenseIssues, suggestCreators } from "~~/shared/cleanup"

/** Everything the “To clean up” page shows. Read-only. */
export default defineEventHandler(() => {
  const db = getDb()
  const creators = suggestCreators(db)
  // Sizes come from the robot: walking the folders can take minutes.
  const size = measured(db), folders = asideFolders()
  if (folders.length && (!size || Date.now() - size.at > 86_400_000 || folders.some((f) => !size.folders[f]))) askFor(db, "measure")
  const busy = db.prepare("SELECT id, kind, payload_json, status FROM chores WHERE status IN ('waiting', 'working') AND kind != 'measure' ORDER BY id").all()
  return {
    supports: findSupports(db),
    archives: db.prepare("SELECT id, name, license, creator, collection, path, total_size FROM models WHERE missing_since IS NULL AND completeness = 'archive' ORDER BY name").all(),
    aside: folders.map((name) => ({ name, ...(size?.folders[name] ?? { files: null, bytes: null }) })),
    disk: disk(),
    busy,
    failed: db.prepare("SELECT id, kind, payload_json, note FROM chores WHERE status = 'failed' AND finished_at > datetime('now', '-7 days') ORDER BY id DESC LIMIT 20").all(),
    duplicates: findDuplicates(db),
    creators: creators.suggestions,
    unknown_creators: creators.unknown,
    licenses: findLicenseIssues(db),
    without_license: (db.prepare("SELECT COUNT(*) AS n FROM models WHERE missing_since IS NULL AND held = 0 AND (license IS NULL OR license = '')").get() as { n: number }).n,
  }
})
