import { getDb } from "~~/shared/db"

/** Facets for filter chips: licenses, creators, types, completeness values. */
export default defineEventHandler(() => {
  const db = getDb()
  const facet = (col: string) =>
    db
      .prepare(
        `SELECT ${col} AS value, COUNT(*) AS count FROM models
         WHERE ${col} IS NOT NULL AND ${col} != '' GROUP BY ${col} ORDER BY count DESC`,
      )
      .all()
  return {
    licenses: facet("license"),
    creators: facet("creator"),
    types: facet("type"),
    completions: facet("completeness"),
  }
})