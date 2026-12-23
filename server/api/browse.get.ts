import path from "node:path"
import { getDb } from "~~/shared/db"
import { buildFilter, groups, isGroupBy } from "~~/shared/library"
import { collectionLabel } from "~~/shared/names"

/**
 * Folders of the library page. `by`: license, creator, collection; the other
 * parameters are the filters of /api/models. `categories` counts ignore the category filter.
 */
export default defineEventHandler((event) => {
  const query = getQuery(event)
  if (!isGroupBy(query.by)) throw createError({ statusCode: 400, statusMessage: "by: license, creator, collection or category" })
  const db = getDb()
  const root = path.resolve(process.env.ATELIER_LIBRARY_PATH ?? "")
  const { where, params } = buildFilter({ ...query, category: undefined })
  const rows = groups(db, query.by, query)
  return {
    categories: db.prepare(`SELECT COALESCE(m.category, '') AS value, COUNT(*) AS count FROM models m WHERE ${where} GROUP BY 1 ORDER BY 2 DESC`).all(...params) as Array<{ value: string; count: number }>,
    groups: rows.map((g) => ({
      value: g.value, count: g.count, universe: g.universe,
      label: query.by === "collection" ? collectionLabel(g.value, { license: String(query.license ?? ""), creator: String(query.creator ?? "") }) : g.value,
      cover: g.image ? `/api/file?path=${encodeURIComponent(path.relative(root, path.join(g.path, g.image)))}` : null,
      drawing: g.render ? `/api/preview/${g.render}` : null,
    })),
  }
})
