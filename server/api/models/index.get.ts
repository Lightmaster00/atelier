import { getDb } from "~~/server/utils/db"

/**
 * Liste des modèles, avec recherche optionnelle ?q=…
 * - q ≥ 3 caractères : FTS5 trigramme (français, anglais, japonais / CJK).
 * - q < 3 caractères : le tokenizer trigramme exige 3 caractères minimum
 *   pour MATCH ; repli sur LIKE sous-chaîne.
 */
export default defineEventHandler((event) => {
  const query = getQuery(event)
  const q = typeof query.q === "string" ? query.q.trim() : ""
  const limit = Math.min(Number(query.limit ?? 50), 200)
  const offset = Number(query.offset ?? 0)
  const db = getDb()

  if (q && [...q].length >= 3) {
    return db
      .prepare(
        `SELECT m.* FROM models_fts f
         JOIN models m ON m.id = f.model_id
         WHERE models_fts MATCH ?
         ORDER BY rank LIMIT ? OFFSET ?`,
      )
      .all(q, limit, offset)
  }

  if (q) {
    const like = `%${q}%`
    return db
      .prepare(
        `SELECT * FROM models
         WHERE name LIKE ? OR license LIKE ? OR character_name LIKE ?
         ORDER BY name LIMIT ? OFFSET ?`,
      )
      .all(like, like, like, limit, offset)
  }

  return db
    .prepare("SELECT * FROM models ORDER BY name LIMIT ? OFFSET ?")
    .all(limit, offset)
})