import path from "node:path"
import { getDb } from "~~/shared/db"

/**
 * Liste des modèles avec filtres : q (recherche), license, creator, type,
 * completeness. La recherche passe par FTS5 trigramme si ≥ 3 caractères
 * (français, anglais, japonais / CJK), sinon repli LIKE.
 */
export default defineEventHandler((event) => {
  const query = getQuery(event)
  const q = typeof query.q === "string" ? query.q.trim() : ""
  const license = typeof query.license === "string" ? query.license : ""
  const creator = typeof query.creator === "string" ? query.creator : ""
  const type = typeof query.type === "string" ? query.type : ""
  const completeness = typeof query.completeness === "string" ? query.completeness : ""
  const limit = Math.min(Number(query.limit ?? 50), 200)
  const offset = Number(query.offset ?? 0)
  const db = getDb()

  const where: string[] = []
  const params: unknown[] = []

  if (q && [...q].length >= 3) {
    where.push("m.id IN (SELECT model_id FROM models_fts WHERE models_fts MATCH ?)")
    params.push(q)
  } else if (q) {
    where.push("(m.name LIKE ? OR m.license LIKE ? OR m.character_name LIKE ?)")
    const like = `%${q}%`
    params.push(like, like, like)
  }
  if (license) { where.push("m.license = ?"); params.push(license) }
  if (creator) { where.push("m.creator = ?"); params.push(creator) }
  if (type) { where.push("m.type = ?"); params.push(type) }
  if (completeness) { where.push("m.completeness = ?"); params.push(completeness) }

  const clause = where.length ? `WHERE ${where.join(" AND ")}` : ""
  const rows = db
    .prepare(
      `SELECT m.*,
              (SELECT COUNT(*) FROM model_files f WHERE f.model_id = m.id AND f.is_image = 0) AS file_count,
              (SELECT f.rel_path || '@@' || m.path FROM model_files f WHERE f.model_id = m.id AND f.is_image = 1 ORDER BY f.rel_path LIMIT 1) AS cover
       FROM models m ${clause}
       ORDER BY m.name LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as Array<Record<string, unknown>>

  // Vignette : chemin relatif à la racine de la bibliothèque, servi par /api/file.
  const root = process.env.ATELIER_LIBRARY_PATH ?? ""
  for (const row of rows) {
    let coverUrl: string | null = null
    if (typeof row.cover === "string" && root) {
      const [relInModel, modelPath] = (row.cover as string).split("@@")
      const relToRoot = path.relative(path.resolve(root), path.resolve(path.dirname(modelPath as string), relInModel))
      if (relToRoot && !relToRoot.startsWith("..")) {
        coverUrl = `/api/file?path=${encodeURIComponent(relToRoot)}`
      }
    }
    const { cover: _c, ...rest } = row
    rows[rows.indexOf(row)] = { ...rest, cover_url: coverUrl }
  }
  return rows
})