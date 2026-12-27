import { getDb, getMode } from "~~/shared/db"
import { credential, isReady, SOURCES } from "../../../robot/sources"
import { sourceState } from "../../../robot/identify"

const PAGE = 60
/** What each list shows: a page was found, nothing was found (or not looked for yet), left for later by hand. */
const LISTS: Record<string, string> = {
  found: "j.status = 'proposed'",
  unknown: "(j.status IS NULL OR j.status IN ('nothing', 'failed', 'done'))",
  skipped: "j.status = 'skipped'",
}

/** Identification page: progress, sources (never their keys), models waiting, last moves. */
export default defineEventHandler((event) => {
  const db = getDb()
  const { offset, list, pack, q } = getQuery(event)
  const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n
  const from = `FROM models m LEFT JOIN identify_jobs j ON j.model_id = m.id
    WHERE m.missing_since IS NULL AND (m.held = 1 OR (j.status = 'proposed' AND (m.creator IS NULL OR m.creator IN ('', 'Inconnu'))))`
  const counts = Object.fromEntries(Object.entries(LISTS).map(([k, sql]) => [k, count(`SELECT COUNT(*) AS n ${from} AND ${sql}`)]))
  const wanted = typeof list === "string" && LISTS[list] ? list : counts.found ? "found" : "unknown"
  const text = typeof q === "string" ? q.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&") : ""
  const where = `${from} AND ${LISTS[wanted]}${text ? " AND (m.name LIKE @text ESCAPE '\\' OR m.license LIKE @text ESCAPE '\\')" : ""}`
  const narrowed = typeof pack === "string" && pack ? `${where} AND COALESCE(m.collection, '') = @pack` : where
  const params = { text: `%${text}%`, pack: String(pack ?? "") }
  const rows = db.prepare(
    `SELECT m.id, m.name, m.license, m.creator, m.collection, m.path, m.mesh_count, m.render, m.cover, j.status, j.query, j.candidates_json, j.proposed_json, j.note
     ${narrowed} ORDER BY COALESCE(j.candidates_json, '') NOT LIKE '%"picture"%', m.collection COLLATE NOCASE, m.name COLLATE NOCASE, m.id LIMIT ${PAGE} OFFSET @offset`,
  ).all({ ...params, offset: Math.max(0, Math.trunc(Number(offset)) || 0) }) as Array<Record<string, any>>
  const get = credential(db)
  return {
    mode: getMode(db, "identify"), list: wanted, counts,
    waiting: count("SELECT COUNT(*) AS n FROM models WHERE held = 1 AND missing_since IS NULL"),
    left: count("SELECT COUNT(*) AS n FROM models m WHERE held = 1 AND missing_since IS NULL AND mesh_count > 0 AND NOT EXISTS (SELECT 1 FROM identify_jobs j WHERE j.model_id = m.id)"),
    total: (db.prepare(`SELECT COUNT(*) AS n ${narrowed}`).get(params) as { n: number }).n,
    ids: (db.prepare(`SELECT m.id ${narrowed}`).all(params) as Array<{ id: number }>).map((r) => r.id),
    packs: db.prepare(`SELECT COALESCE(m.collection, '') AS value, COUNT(*) AS count ${where} GROUP BY 1 ORDER BY 2 DESC`).all(params),
    sources: SOURCES.map((s) => {
      const state = sourceState(db, s.id)
      return {
        id: s.id, label: s.label, ready: isReady(db, s), used: state.used ?? 0, per_day: s.perDay, error: state.error ?? null, paused: (state.until ?? 0) > Date.now(),
        fields: s.fields.map((f) => ({ key: f.key, secret: f.secret, set: !!get(f.key), value: f.secret ? "" : get(f.key) })),
      }
    }),
    items: rows.map(({ candidates_json, proposed_json, render, cover, ...r }) => ({
      ...r, candidates: JSON.parse(candidates_json || "[]"), proposed: JSON.parse(proposed_json || "null"),
      cover_url: thumbUrl(cover), render_url: drawingUrl(render),
    })),
    moves: db.prepare("SELECT id, model_id, from_path, to_path, by, name_before, name_after, at, undone_at FROM identify_moves ORDER BY id DESC LIMIT 30").all(),
  }
})
