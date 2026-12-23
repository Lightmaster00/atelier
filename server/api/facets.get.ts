import { getDb } from "~~/shared/db"

/** Facets for the filters: licenses, creators, types, completeness values, tags. */
export default defineEventHandler(() => {
  const db = getDb()
  const facet = (col: string) =>
    db
      .prepare(
        `SELECT ${col} AS value, COUNT(*) AS count FROM models
         WHERE ${col} IS NOT NULL AND ${col} != '' AND missing_since IS NULL AND held = 0 GROUP BY ${col} ORDER BY ${col} COLLATE NOCASE`,
      )
      .all()
  return {
    licenses: facet("license"),
    creators: facet("creator"),
    types: facet("type"),
    completions: facet("completeness"),
    tags: db.prepare(
      `SELECT t.tag AS value, COUNT(*) AS count FROM model_tags t JOIN models m ON m.id = t.model_id
       WHERE m.missing_since IS NULL AND held = 0 GROUP BY t.tag ORDER BY t.tag`,
    ).all(),
    nsfw: (db.prepare("SELECT COUNT(*) AS n FROM models WHERE nsfw = 1 AND missing_since IS NULL AND held = 0").get() as { n: number }).n,
  }
})
