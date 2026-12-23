import { getDb, getSetting } from "~~/shared/db"
import { credential, isReady, SOURCES } from "../../../robot/sources"
import { sourceState } from "../../../robot/identify"

const PAGE = 20

/** Identification page: progress, sources (never their keys), questions waiting for an answer, last moves. */
export default defineEventHandler((event) => {
  const db = getDb()
  const { offset, status } = getQuery(event)
  const wanted = ["proposed", "nothing", "skipped", "failed"].includes(String(status)) ? String(status) : "proposed"
  const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n
  const scope = "m.missing_since IS NULL AND (m.held = 1 OR m.creator IS NULL OR m.creator IN ('', 'Inconnu'))"
  const rows = db.prepare(
    `SELECT m.id, m.name, m.license, m.creator, m.collection, m.category, m.path, m.render, m.held, j.status, j.query, j.candidates_json, j.proposed_json, j.note,
       (SELECT rel_path FROM model_files f WHERE f.model_id = m.id AND f.is_image = 1 ORDER BY f.id LIMIT 1) AS picture
     FROM identify_jobs j JOIN models m ON m.id = j.model_id WHERE j.status = ? AND ${scope}
     ORDER BY json_array_length(COALESCE(j.candidates_json, '[]')) = 0, m.name COLLATE NOCASE, m.id LIMIT ? OFFSET ?`,
  ).all(wanted, PAGE, Math.max(0, Number(offset) || 0)) as Array<Record<string, any>>
  const get = credential(db)
  return {
    mode: getSetting(db, "identify_mode", "off"),
    waiting: count("SELECT COUNT(*) AS n FROM models WHERE held = 1 AND missing_since IS NULL"),
    unknown: count("SELECT COUNT(*) AS n FROM models WHERE held = 0 AND missing_since IS NULL AND (creator IS NULL OR creator IN ('', 'Inconnu'))"),
    counts: Object.fromEntries((db.prepare(`SELECT j.status, COUNT(*) AS n FROM identify_jobs j JOIN models m ON m.id = j.model_id WHERE ${scope} GROUP BY j.status`).all() as Array<{ status: string; n: number }>).map((r) => [r.status, r.n])),
    filed: count("SELECT COUNT(DISTINCT model_id) AS n FROM identify_moves WHERE undone_at IS NULL"),
    sources: SOURCES.map((s) => {
      const state = sourceState(db, s.id)
      return {
        id: s.id, label: s.label, ready: isReady(db, s), used: state.used ?? 0, per_day: s.perDay, error: state.error ?? null, paused: (state.until ?? 0) > Date.now(),
        fields: s.fields.map((f) => ({ key: f.key, secret: f.secret, set: !!get(f.key), value: f.secret ? "" : get(f.key) })),
      }
    }),
    items: rows.map(({ candidates_json, proposed_json, render, picture, ...r }) => ({
      ...r, candidates: JSON.parse(candidates_json || "[]"), proposed: JSON.parse(proposed_json || "null"),
      cover: picture ? `/api/file?path=${encodeURIComponent(`${r.path}/${picture}`)}` : null, drawing: render ? `/api/preview/${render}` : null,
    })),
    moves: db.prepare("SELECT id, model_id, from_path, to_path, by, name_before, name_after, at, undone_at FROM identify_moves ORDER BY id DESC LIMIT 30").all(),
  }
})
