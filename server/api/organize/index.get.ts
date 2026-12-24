import path from "node:path"
import { getDb, getMode } from "~~/shared/db"
import { planModel, TO_ORGANIZE } from "../../../robot/organize"

const PAGE = 40

/** Organizer page: mode, what comes next (a sample), last changes. */
export default defineEventHandler((event) => {
  const db = getDb()
  const root = path.resolve(process.env.ATELIER_LIBRARY_PATH ?? "")
  const rel = (p: string) => path.relative(root, p)
  const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n
  const next = []
  // Spread over the library rather than forty times the same creator.
  for (const { id } of db.prepare(`SELECT id FROM models WHERE ${TO_ORGANIZE} ORDER BY (id * 7919) % 100003 LIMIT 60`).all() as Array<{ id: number }>) {
    const plan = next.length < 6 ? planModel(id) : null
    if (plan) next.push({ id, from: rel(plan.from), to: rel(plan.to), files: plan.files.slice(0, 3), more: Math.max(0, plan.files.length - 3) })
  }
  const before = Number(getQuery(event).before) || Number.MAX_SAFE_INTEGER
  const moves = db.prepare(
    `SELECT o.id, o.model_id, o.from_path, o.to_path, o.files_json, o.status, o.at, m.name FROM organize_moves o JOIN models m ON m.id = o.model_id
     WHERE o.status != 'pending' AND o.id < ? ORDER BY o.id DESC LIMIT ${PAGE}`,
  ).all(before) as Array<{ id: number; from_path: string; to_path: string; files_json: string }>
  return {
    mode: getMode(db, "organize"),
    left: count(`SELECT COUNT(*) AS n FROM models WHERE ${TO_ORGANIZE}`),
    kept: count("SELECT COUNT(*) AS n FROM models WHERE names_kept = 1 AND missing_since IS NULL"),
    done: count("SELECT COUNT(DISTINCT model_id) AS n FROM organize_moves WHERE status = 'done'"),
    next,
    more: moves.length === PAGE,
    moves: moves.map(({ files_json, from_path, to_path, ...m }) => {
      const files = JSON.parse(files_json) as Array<[string, string]>
      return { ...m, from: rel(from_path), to: rel(to_path), files: files.slice(0, 3), more: Math.max(0, files.length - 3) }
    }),
  }
})
