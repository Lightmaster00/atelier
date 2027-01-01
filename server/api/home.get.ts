import { getDb } from "~~/shared/db"
import { groups, STATES } from "~~/shared/library"

interface Row { id: number; name: string; license: string | null; creator: string | null; mesh_count: number; completeness: string; manual_status: string | null; cover: string | null; render: string | null }

/** What the library opens on: a model of the day, a shelf per category, the fullest universes. The choice changes every day, not at every visit. */
export default defineEventHandler(() => {
  const db = getDb()
  const day = Math.floor(Date.now() / 86_400_000)
  const FIELDS = "m.id, m.name, m.license, m.creator, m.mesh_count, m.completeness, m.manual_status, m.cover, m.render"
  /** Only complete models are on show. */
  const SHOWN = `m.missing_since IS NULL AND m.held = 0 AND m.nsfw = 0 AND ${STATES.complete}`
  const TODAY = `((m.id * 7919 + ${day} * 104729) % 100003)`
  const show = ({ cover, render, ...m }: Row) => ({ ...m, cover_url: thumbUrl(cover), render_url: drawingUrl(render) })
  const pick = (where: string, limit: number, ...params: unknown[]) =>
    (db.prepare(`SELECT ${FIELDS} FROM models m WHERE ${SHOWN} AND ${where} ORDER BY ${TODAY} LIMIT ?`).all(...params, limit) as Row[]).map(show)

  // Its photo fills the banner: a large one first, never a thumbnail found somewhere.
  const LARGE = "EXISTS (SELECT 1 FROM model_files f WHERE f.model_id = m.id AND f.thumb = m.cover AND f.size > 60000)"
  const chosen = pick(LARGE, 1)[0] ?? pick("1", 1)[0]
  const hero = chosen ? { ...chosen, photo_url: chosen.cover_url ? `${chosen.cover_url}-l` : null } : null
  const categories = db.prepare(`SELECT COALESCE(m.category, '') AS value, COUNT(*) AS count FROM models m WHERE ${SHOWN} GROUP BY 1 ORDER BY 2 DESC`).all() as Array<{ value: string; count: number }>
  return {
    hero,
    // Added together (a first scan) is not “new”: only what came after counts.
    recent: (db.prepare(`SELECT ${FIELDS} FROM models m WHERE ${SHOWN} AND m.added_at > (SELECT datetime(MIN(added_at), '+1 day') FROM models) ORDER BY m.added_at DESC, m.id DESC LIMIT 6`).all() as Row[]).map(show),
    shelves: categories.filter((c) => c.value && c.count >= 4).slice(0, 4).map((c) => ({ ...c, models: pick("m.category = ? AND m.id != ?", 6, c.value, hero?.id ?? 0) })),
    universes: groups(db, "license", { nsfw: "hide", state: "complete" }).filter((g) => g.value && g.value !== "Original").slice(0, 16).map((g) => ({ value: g.value, count: g.count })),
  }
})
