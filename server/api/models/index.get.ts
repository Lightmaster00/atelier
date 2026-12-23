import path from "node:path"
import { getDb } from "~~/shared/db"
import { buildFilter } from "~~/shared/library"

/**
 * Model list. Filters: q, license, creator, type, completeness, tag, verify,
 * nsfw=hide (`__none__` = without value); sort: name, recent, license, creator,
 * size; limit / offset. The number of matches is in the `x-total-count` header.
 */
export default defineEventHandler((event) => {
  const query = getQuery(event)
  const clamp = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Math.trunc(Number(v ?? fallback))
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback
  }
  const limit = clamp(query.limit, 1, 200, 50)
  const offset = clamp(query.offset, 0, Number.MAX_SAFE_INTEGER, 0)
  const db = getDb()
  const { where, params, order } = buildFilter(query)

  const { n } = db.prepare(`SELECT COUNT(*) AS n FROM models m WHERE ${where}`).get(...params) as { n: number }
  setResponseHeader(event, "x-total-count", String(n))

  const rows = db
    .prepare(
      `SELECT m.*,
              (SELECT COUNT(*) FROM model_files f WHERE f.model_id = m.id AND f.is_image = 0) AS file_count,
              (SELECT f.rel_path FROM model_files f WHERE f.model_id = m.id AND f.is_image = 1 ORDER BY f.rel_path LIMIT 1) AS cover
       FROM models m WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as Array<Record<string, unknown> & { path: string; cover: string | null }>

  // Thumbnail: path relative to the library root, served by /api/file.
  const root = path.resolve(process.env.ATELIER_LIBRARY_PATH ?? "")
  return rows.map(({ cover, ...row }) => ({
    ...row,
    render_url: row.render ? `/api/preview/${row.render}` : null,
    cover_url: cover ? `/api/file?path=${encodeURIComponent(path.relative(root, path.join(row.path, cover)))}` : null,
  }))
})
