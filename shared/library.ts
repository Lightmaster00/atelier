import type Database from "better-sqlite3"
import { createHash } from "node:crypto"
import path from "node:path"
import { UNIVERSES, universeOf } from "./names"

/**
 * Library queries shared by the API, the robot and the tests:
 * columns added in 0.2, full-text index, filters, bulk selection.
 */

function addColumn(db: Database.Database, table: string, definition: string) {
  const name = definition.split(" ")[0]
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
  if (!columns.some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`)
}

export function ensureLibrary(db: Database.Database) {
  addColumn(db, "models", "nsfw INTEGER NOT NULL DEFAULT 0")
  addColumn(db, "models", "description TEXT")
  addColumn(db, "models", "source_url TEXT")
  addColumn(db, "models", "added_at TEXT")
  addColumn(db, "models", "total_size INTEGER NOT NULL DEFAULT 0")
  addColumn(db, "models", "mesh_count INTEGER NOT NULL DEFAULT 0")
  addColumn(db, "models", "signature TEXT") // sorted mesh sizes, hashed: same value = probable duplicate
  addColumn(db, "models", "missing_since TEXT") // folder gone from the disk: hidden, never deleted
  addColumn(db, "model_files", "geometry_done INTEGER NOT NULL DEFAULT 0")
  addColumn(db, "model_files", "preview TEXT") // light mesh in appdata/previews
  addColumn(db, "models", "render TEXT") // picture drawn from the previews
  addColumn(db, "models", "up TEXT") // axis pointing up, found by the robot
  addColumn(db, "models", "up_manual TEXT") // the same, chosen by hand (kept in .meta3d.json)
  const fresh = !(db.prepare("PRAGMA table_info(models)").all() as Array<{ name: string }>).some((c) => c.name === "universe")
  addColumn(db, "models", "universe TEXT") // family of its license: comics, games, anime… (shared/names.ts)
  addColumn(db, "models", "held INTEGER NOT NULL DEFAULT 0") // set aside, waiting to be identified
  addColumn(db, "models", "cover TEXT") // thumb key of the picture that stands for the model
  addColumn(db, "models", "organized_at TEXT") // last check by the organizer (robot/organize.ts)
  addColumn(db, "models", "names_kept INTEGER NOT NULL DEFAULT 0") // put back by hand: the organizer leaves it alone
  addColumn(db, "model_files", "thumb TEXT") // pictures only: name of its thumbnails in appdata/thumbs
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_model_files_thumb ON model_files(thumb) WHERE thumb IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_model_files_size ON model_files(size);
    -- Width and height of the pictures, by thumbnail name: it follows a file that is renamed or read again. 0 when unreadable.
    CREATE TABLE IF NOT EXISTS picture_sizes (thumb TEXT PRIMARY KEY, w INTEGER NOT NULL, h INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS organize_moves (
      id INTEGER PRIMARY KEY, model_id INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      from_path TEXT NOT NULL, to_path TEXT NOT NULL, files_json TEXT NOT NULL, sheet_before TEXT,
      status TEXT NOT NULL, -- pending | done | undone
      at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS drops (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL,
      status TEXT NOT NULL, -- uploading | waiting | working | done | duplicate | failed
      source_path TEXT, source_mark TEXT, options_json TEXT NOT NULL DEFAULT '{}',
      model_id INTEGER REFERENCES models(id) ON DELETE SET NULL, note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT
    );
  `)
  db.exec(`
    CREATE TABLE IF NOT EXISTS identify_jobs (
      model_id INTEGER PRIMARY KEY REFERENCES models(id) ON DELETE CASCADE,
      status TEXT NOT NULL, -- proposed | done | nothing | skipped | failed
      query TEXT, candidates_json TEXT, proposed_json TEXT, note TEXT, checked_at TEXT
    );
    CREATE TABLE IF NOT EXISTS identify_moves (
      id INTEGER PRIMARY KEY, model_id INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      from_path TEXT NOT NULL, to_path TEXT NOT NULL, meta_before TEXT, image TEXT, was_held INTEGER NOT NULL,
      by TEXT NOT NULL, name_before TEXT NOT NULL, name_after TEXT NOT NULL,
      at TEXT NOT NULL DEFAULT (datetime('now')), undone_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_models_held ON models(held) WHERE held = 1;
  `)
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_model_files_pending ON model_files(model_id, id) WHERE geometry_done = 0;
    CREATE TABLE IF NOT EXISTS preview_requests (model_id INTEGER PRIMARY KEY REFERENCES models(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS shortlist (
      model_id INTEGER PRIMARY KEY REFERENCES models(id) ON DELETE CASCADE,
      added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      added_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  // Dimensions read by an older version of shared/geometry.ts are measured again, in the background.
  const GEOMETRY_VERSION = 3
  if ((db.pragma("user_version", { simple: true }) as number) < GEOMETRY_VERSION) {
    db.exec("UPDATE model_files SET geometry_done = CASE WHEN ext IN ('.stl', '.obj', '.3mf') AND size > 0 THEN 0 ELSE 1 END")
    db.pragma(`user_version = ${GEOMETRY_VERSION}`)
  }
  db.exec(`
    UPDATE models SET added_at = updated_at WHERE added_at IS NULL;
    CREATE TABLE IF NOT EXISTS model_tags (
      model_id INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      tag      TEXT NOT NULL COLLATE NOCASE,
      PRIMARY KEY (model_id, tag)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS cleanup_ignored (
      kind TEXT NOT NULL,
      key  TEXT NOT NULL,
      PRIMARY KEY (kind, key)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_model_tags_tag ON model_tags(tag);
    CREATE INDEX IF NOT EXISTS idx_models_license ON models(license);
    CREATE INDEX IF NOT EXISTS idx_models_creator ON models(creator);
    CREATE INDEX IF NOT EXISTS idx_models_signature ON models(signature);
  `)

  // Libraries indexed before thumbnails existed.
  const bare = db.prepare("SELECT f.id, f.rel_path, f.size, m.path FROM model_files f JOIN models m ON m.id = f.model_id WHERE f.is_image = 1 AND f.thumb IS NULL").all() as Array<{ id: number; rel_path: string; size: number; path: string }>
  if (bare.length) {
    const set = db.prepare("UPDATE model_files SET thumb = ? WHERE id = ?")
    db.transaction(() => {
      for (const f of bare) set.run(thumbKey(path.join(f.path, f.rel_path), f.size), f.id)
      db.exec(`UPDATE models SET cover = ${COVER_OF("models.id")}`)
    }).immediate()
  }

  // The full-text index gained columns: rebuild it from the tables.
  const fts = db.prepare("PRAGMA table_info(models_fts)").all() as Array<{ name: string }>
  if (!fts.some((c) => c.name === "tags")) {
    db.transaction(() => {
      db.exec(`
        DROP TABLE IF EXISTS models_fts;
        CREATE VIRTUAL TABLE models_fts USING fts5(
          model_id UNINDEXED, title, license, character_name, creator, collection, tags, tokenize = 'trigram'
        );
      `)
      for (const { id } of db.prepare("SELECT id FROM models").all() as Array<{ id: number }>) indexModel(db, id)
    })()
  } else if (fresh) {
    db.transaction(() => { for (const { id } of db.prepare("SELECT id FROM models").all() as Array<{ id: number }>) indexModel(db, id) })()
  }
}

/** Name of the thumbnails of a picture. Kept in the database when the file is renamed. */
export const thumbKey = (file: string, size: number) => createHash("sha1").update(`${file}\0${size}`).digest("hex")
/** Wider than a poster: on sites that sell models, an advert with the model lost in the middle. */
export const WIDE = "COALESCE(s.w > s.h * 1.2, 0)"
const NOT_A_PORTRAIT = ["guide", "instruction", "assembly", "manual", "logo", "banner", "turnaround", "exploded", "readme", "scale", "license", "thank"].map((w) => `f.rel_path LIKE '%${w}%'`).join(" OR ")
/** The picture that stands for a model: one added by hand, else an upright one that shows it, large enough; those at the root before those of its sub-folders. */
const COVER_OF = (id: string) => `(SELECT f.thumb FROM model_files f LEFT JOIN picture_sizes s ON s.thumb = f.thumb WHERE f.model_id = ${id} AND f.is_image = 1 AND f.size > 0
  ORDER BY CASE WHEN f.rel_path LIKE 'photo-atelier-%' THEN f.rel_path END DESC, COALESCE(s.w = 0, 0), ${WIDE}, (${NOT_A_PORTRAIT}), COALESCE(min(s.w, s.h) < 400, 0), instr(f.rel_path, '/') > 0, f.rel_path LIMIT 1)`
export const refreshCover = (db: Database.Database, id: number) => { db.prepare(`UPDATE models SET cover = ${COVER_OF("models.id")} WHERE id = ?`).run(id) }

/** Refreshes one model in the full-text index (its rowid is the model id). */
export function indexModel(db: Database.Database, id: number) {
  db.prepare("DELETE FROM models_fts WHERE rowid = ?").run(id)
  const m = db.prepare("SELECT name, path, license FROM models WHERE id = ?").get(id) as { name: string; path: string; license: string | null } | undefined
  if (!m) return
  db.prepare("UPDATE models SET universe = ? WHERE id = ?").run(universeOf(m.license), id)
  // The folder name stays searchable next to the clean one.
  const folder = path.basename(m.path)
  db.prepare(
    `INSERT INTO models_fts (rowid, model_id, title, license, character_name, creator, collection, tags)
     SELECT m.id, m.id, ?, COALESCE(m.license, ''), COALESCE(m.character_name, ''), COALESCE(m.creator, ''),
            COALESCE(m.collection, ''), COALESCE((SELECT group_concat(tag, ' ') FROM model_tags WHERE model_id = m.id), '')
     FROM models m WHERE m.id = ?`,
  ).run(folder === m.name ? m.name : `${m.name} ${folder}`, id)
}

export function setTags(db: Database.Database, id: number, tags: string[]) {
  db.prepare("DELETE FROM model_tags WHERE model_id = ?").run(id)
  const insert = db.prepare("INSERT OR IGNORE INTO model_tags (model_id, tag) VALUES (?, ?)")
  for (const tag of tags) insert.run(id, tag)
}

export function getTags(db: Database.Database, id: number): string[] {
  return (db.prepare("SELECT tag FROM model_tags WHERE model_id = ? ORDER BY tag").all(id) as Array<{ tag: string }>).map((r) => r.tag)
}

export const UNKNOWN_CREATOR = "Inconnu"
/** The creator, or null when the value only sorts: “Uncategorized” or “02 - DC” is a folder, “CGTrader” a shop: nobody signs that. */
export const knownCreator = (creator: string | null | undefined): string | null =>
  creator && !/^(\d{1,3} - .*|uncategorized|unknown.*|inconnu|divers|misc|cgtrader|cults(3d)?|thingiverse|printables|makerworld|myminifactory|patreon|gumroad|artstation|google drive|to identify|downloads?|none|n\/?a)$/i.test(creator.trim()) ? creator : null
/** Filter value meaning “no value”. */
export const NONE = "__none__"

const SORTS: Record<string, string> = {
  name: "m.name COLLATE NOCASE, m.id",
  recent: "m.added_at DESC, m.id DESC",
  license: "m.license IS NULL, m.license COLLATE NOCASE, m.name COLLATE NOCASE, m.id",
  creator: "m.creator COLLATE NOCASE, m.name COLLATE NOCASE, m.id",
  size: "m.total_size DESC, m.id",
}

/** Same seed, same order: “show more” never repeats a model. */
function shuffled(seed: string): string {
  const n = (Math.abs(Math.trunc(Number(seed))) || 1) % 1_000_003
  return `((m.id * 7919 + ${n}) * 104729) % 1000003, m.id`
}

export interface Group { value: string; count: number; universe: string; model_id: number; cover: string | null; render: string | null }
const GROUPS = ["license", "creator", "collection", "category"] as const
export type GroupBy = (typeof GROUPS)[number]
export const isGroupBy = (v: unknown): v is GroupBy => GROUPS.includes(v as GroupBy)

/** Folders of the library page: how many models, and the best picture to stand for them. */
export function groups(db: Database.Database, by: GroupBy, query: Record<string, unknown>): Group[] {
  const { where, params } = buildFilter(query)
  return (db.prepare(
    `WITH ranked AS (
       SELECT COALESCE(m.${by}, '') AS value, m.universe, m.id AS model_id, m.cover, m.render,
              COUNT(*) OVER (PARTITION BY COALESCE(m.${by}, '')) AS count,
              ROW_NUMBER() OVER (PARTITION BY COALESCE(m.${by}, '') ORDER BY m.nsfw, m.cover IS NULL, m.render IS NULL, m.total_size DESC, m.id) AS rank
       FROM models m WHERE ${where}
     )
     SELECT value, count, universe, model_id, cover, render FROM ranked WHERE rank = 1 ORDER BY count DESC, value COLLATE NOCASE`,
  ).all(...params) as Group[]).map((g) => ({ ...g, universe: UNIVERSES.includes(g.universe as never) ? g.universe : "other" }))
}

/** How ready a model is to be shown. A person who checked or printed it knows better than the names of its files. */
const SOLID = `(m.mesh_count > 0 AND COALESCE(m.license, '') != '' AND COALESCE(m.creator, '') NOT IN ('', '${UNKNOWN_CREATOR}')
  AND (COALESCE(m.manual_status, '') IN ('verifie_complet', 'imprime_avec_succes') OR (COALESCE(m.completeness, '') NOT LIKE '%incomplet%' AND COALESCE(m.completeness, '') NOT IN ('archive', 'vide'))))`
const PHOTO = "COALESCE(m.cover, '') != ''"
export const STATES = { complete: `(${SOLID} AND ${PHOTO})`, nophoto: `(${SOLID} AND NOT ${PHOTO})`, todo: `NOT ${SOLID}` } as const
export type State = keyof typeof STATES

/** How many models of each state match the other filters. */
export function countStates(db: Database.Database, query: Record<string, unknown>): Record<State, number> {
  const { where, params } = buildFilter({ ...query, state: undefined })
  return db.prepare(`SELECT ${Object.entries(STATES).map(([k, sql]) => `COALESCE(SUM(${sql}), 0) AS ${k}`).join(", ")} FROM models m WHERE ${where}`).get(...params) as Record<State, number>
}

/** What keeps a model from being complete. */
export function lacks(m: { mesh_count?: number | null; license?: string | null; creator?: string | null; cover?: string | null; completeness?: string | null; manual_status?: string | null }): string[] {
  const out: string[] = []
  const checked = m.manual_status === "verifie_complet" || m.manual_status === "imprime_avec_succes"
  if (m.completeness === "archive") out.push("archive")
  else if (!m.mesh_count) out.push("mesh")
  else if (!checked && /incomplet/.test(m.completeness ?? "")) out.push("parts")
  if (!m.license) out.push("license")
  if (!m.creator || m.creator === UNKNOWN_CREATOR) out.push("creator")
  if (!m.cover) out.push("photo")
  return out
}

export function buildFilter(query: Record<string, unknown>): { where: string; params: unknown[]; order: string } {
  const get = (key: string) => (typeof query[key] === "string" ? (query[key] as string).trim() : "")
  // Models set aside have their own page.
  const where = ["m.missing_since IS NULL", "m.held = 0"]
  const params: unknown[] = []

  // Every word must match. The trigram index needs 3 characters; shorter words use LIKE.
  for (const word of get("q").split(/\s+/).filter(Boolean).slice(0, 10)) {
    if ([...word].length >= 3) {
      where.push("m.id IN (SELECT rowid FROM models_fts WHERE models_fts MATCH ?)")
      params.push(`"${word.replaceAll('"', '""')}"`)
    } else {
      where.push("(m.name LIKE ? ESCAPE '\\' OR m.license LIKE ? ESCAPE '\\' OR m.character_name LIKE ? ESCAPE '\\')")
      const like = `%${word.replace(/[\\%_]/g, "\\$&")}%`
      params.push(like, like, like)
    }
  }
  for (const column of ["license", "creator", "type", "completeness", "category", "collection", "universe"]) {
    const value = get(column)
    if (value === NONE) where.push(column === "creator" ? `(m.creator IS NULL OR m.creator IN ('', '${UNKNOWN_CREATOR}'))` : `(m.${column} IS NULL OR m.${column} = '')`)
    else if (value) { where.push(`m.${column} = ?`); params.push(value) }
  }
  if (get("tag") === NONE) where.push("NOT EXISTS (SELECT 1 FROM model_tags t WHERE t.model_id = m.id)")
  else if (get("tag")) { where.push("m.id IN (SELECT model_id FROM model_tags WHERE tag = ?)"); params.push(get("tag")) }
  if (Object.hasOwn(STATES, get("state"))) where.push(STATES[get("state") as State])
  if (get("verify")) where.push("m.verify_state = 'a_verifier'")
  if (get("printed") === "no") where.push("COALESCE(m.manual_status, '') != 'imprime_avec_succes' AND NOT EXISTS (SELECT 1 FROM prints p WHERE p.model_id = m.id AND p.result = 'reussi')")
  if (get("meshes")) where.push("m.mesh_count > 0")
  if (get("nsfw") === "hide") where.push("m.nsfw = 0")

  let order = get("sort") === "random" ? shuffled(get("seed")) : SORTS[get("sort")] ?? SORTS.name!
  // A search shows the names that match before the creators and collections that do.
  if (get("q") && !get("sort")) {
    const text = get("q").replaceAll("\0", "").slice(0, 100).replace(/[\\%_]/g, "\\$&").replaceAll("'", "''")
    order = `m.name LIKE '${text}%' ESCAPE '\\' DESC, m.name LIKE '%${text}%' ESCAPE '\\' DESC, ${order}`
  }
  return { where: where.join(" AND "), params, order }
}
