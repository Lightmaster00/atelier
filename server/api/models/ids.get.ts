import { getDb } from "~~/shared/db"
import { buildFilter } from "~~/shared/library"

/** Ids of every model matching the filters — “select all results”. */
export default defineEventHandler((event) => {
  const { where, params } = buildFilter(getQuery(event))
  return (getDb().prepare(`SELECT m.id FROM models m WHERE ${where}`).all(...params) as Array<{ id: number }>).map((r) => r.id)
})
