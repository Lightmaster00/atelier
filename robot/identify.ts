import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import type Database from "better-sqlite3"
import { getDb, getMode } from "../shared/db"
import { cleanName, licenseIn } from "../shared/names"
import { certain, sameCreator, cleanTitle, creatorFromText, creatorInside, folderName, normalize, rank, recurringCreators, searchText } from "../shared/identify"
import type { Candidate, Local, Scored } from "../shared/identify"
import { findLicenseIssues } from "../shared/cleanup"
import { indexModel, knownCreator, refreshCover, setTags, thumbKey, UNKNOWN_CREATOR } from "../shared/library"
import { config } from "./config"
import { content } from "./content"
import { prints, samePhoto } from "./pictures"
import { handOver } from "./owner"
import { targetSegments } from "./layout"
import { metaPath, readMeta, saveMeta } from "./meta"
import type { WebInfo } from "./meta"
import { cleanTags } from "./sheet"
import { credential, downloadImage, isReady, linkPreview, SourceError, SOURCES } from "./sources"
import type { Source } from "./sources"

/**
 * Identification robot: looks each model up on the internet, fills in its
 * name, creator, picture, description and tags, then files its folder.
 * Certain matches are filed alone; the others wait for a click. Every move is
 * recorded and can be undone.
 */
interface ModelRow { id: number; path: string; name: string; category: string; license: string | null; creator: string | null; collection: string | null; held: number }
export interface Filing { name: string; creator: string; license: string; collection: string; category?: string }

const COLUMNS = "id, path, name, category, license, creator, collection, held"
const known = knownCreator
const getModel = (db: Database.Database, id: number) => db.prepare(`SELECT ${COLUMNS} FROM models WHERE id = ? AND missing_since IS NULL`).get(id) as ModelRow | undefined

function localOf(db: Database.Database, m: ModelRow): Local {
  const files = (db.prepare("SELECT rel_path FROM model_files WHERE model_id = ? LIMIT 200").all(m.id) as Array<{ rel_path: string }>).map((f) => f.rel_path)
  return { name: m.name, creator: known(m.creator), license: m.license, collection: m.collection, files }
}

// ---------------------------------------------------------------- filing

/** Existing folder of that name whatever its case or accents: no “Thorgal” next to “THORGAL”. */
export function existingName(parent: string, name: string): string | undefined {
  try {
    const key = (s: string) => folderName(s).toLowerCase() // “Clair Obscur: Expedition 33” is found too
    const all = readdirSync(parent)
    return all.includes(name) ? name : all.find((e) => key(e) === key(name))
  } catch {
    return undefined
  }
}

/** Free destination for a model. The last level is always a new folder. */
export function destination(m: { category: string; path: string }, f: Filing): string {
  const segments = targetSegments({ ...f, category: f.category || m.category || "figures" }).map(folderName)
  let dir = path.resolve(config.libraryPath)
  for (const s of segments.slice(0, -1)) dir = path.join(dir, existingName(dir, s) ?? s)
  const last = segments.at(-1)!
  for (let n = 1; ; n++) {
    const name = n === 1 ? last : `${last} (${n})`
    const target = path.join(dir, name)
    if (target === m.path) return target
    if (!existingName(dir, name) && !getDb().prepare("SELECT 1 FROM models WHERE path = ?").get(target)) return target
  }
}

/** Rename when possible; across disks, a checked copy then the removal of the source. */
export function moveFolder(from: string, to: string) {
  if (to === from) return
  if (`${to}${path.sep}`.startsWith(`${from}${path.sep}`)) throw new Error("the destination is inside the source")
  if (existsSync(to)) throw new Error("the destination already exists")
  mkdirSync(path.dirname(to), { recursive: true })
  try {
    renameSync(from, to)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EXDEV") throw err
    const partial = `${to}.partial`
    cpSync(from, partial, { recursive: true, errorOnExist: true, force: false })
    const check = (a: string, b: string) => {
      for (const e of readdirSync(a, { withFileTypes: true })) {
        const x = path.join(a, e.name), y = path.join(b, e.name)
        if (e.isDirectory()) check(x, y)
        else if (statSync(x).size !== statSync(y).size) throw new Error(`size differs after the copy: ${x}`)
      }
    }
    check(from, partial)
    renameSync(partial, to)
    rmSync(from, { recursive: true })
  }
  handOver(to)
}

/** Removes the folders left empty by a move, never the root itself. */
export function pruneEmpty(dir: string, root: string) {
  while (dir.startsWith(root + path.sep)) {
    try {
      const left = readdirSync(dir)
      if (left.length && left.every((f) => f === ".DS_Store" || f === "Thumbs.db")) for (const f of left) rmSync(path.join(dir, f))
      rmdirSync(dir) // refuses a folder that is not empty
    } catch {
      return
    }
    dir = path.dirname(dir)
  }
}

export interface Applied { target: string; moved: boolean; picture: boolean }

/** Writes what was found, adds the picture, moves the folder when it has to, and records how to undo it all. */
export async function applyIdentity(modelId: number, filing: Filing, from: Partial<Candidate> | null, by: "robot" | "user"): Promise<Applied> {
  const db = getDb()
  const m = getModel(db, modelId)
  if (!m || !existsSync(m.path)) throw new Error("model not found")
  const before = existsSync(metaPath(m.path)) ? readFileSync(metaPath(m.path), "utf8") : null
  const meta = readMeta(m.path) ?? { version: 1 as const, locks: {} }

  // The robot never replaces what someone typed.
  if (by === "robot") {
    if (meta.locks.creator && meta.creator) filing = { ...filing, creator: meta.creator }
    if (meta.locks.license && meta.license) filing = { ...filing, license: meta.license }
  } else {
    if (meta.locks.creator) meta.creator = filing.creator
    if (meta.locks.license) meta.license = filing.license
  }

  const creator = known(filing.creator)
  filing = { ...filing, creator: creator ?? "Unknown Creator" }

  // Everything slow happens before the folder is touched.
  const hasPicture = !!db.prepare("SELECT 1 FROM model_files WHERE model_id = ? AND is_image = 1").get(m.id)
  const picture = !hasPicture && from?.image ? await downloadImage(from.image).catch(() => null) : null

  if (getModel(db, m.id)?.path !== m.path) throw new Error("this model has just moved: try again")

  const web: WebInfo = {
    name: filing.name, creator: creator ?? undefined, license: filing.license || undefined, collection: filing.collection,
    description: from?.description, source_url: from?.url, site: from?.site, tags: cleanTags(from?.tags).slice(0, 15),
    original_name: meta.web?.original_name ?? m.name, by, at: new Date().toISOString().slice(0, 10),
  }
  meta.web = web
  const imageName = picture ? `cover_web${picture.ext}` : null
  const imageAdded = !!imageName && !existsSync(path.join(m.path, imageName))
  const relocate = m.held === 1 || !known(m.creator) || by === "user"
  const target = relocate ? destination(m, filing) : m.path

  if (imageAdded) writeFileSync(path.join(m.path, imageName), picture!.data, { flag: "wx" })
  try {
    saveMeta(m.path, meta)
    moveFolder(m.path, target)
  } catch (err) {
    if (imageAdded) rmSync(path.join(m.path, imageName), { force: true })
    if (existsSync(m.path)) before === null ? rmSync(metaPath(m.path), { force: true }) : writeFileSync(metaPath(m.path), before)
    throw err
  }

  db.transaction(() => {
    db.prepare("INSERT INTO identify_moves (model_id, from_path, to_path, meta_before, image, was_held, by, name_before, name_after) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(m.id, m.path, target, before, imageAdded ? imageName : null, m.held, by, m.name, filing.name)
    db.prepare(`UPDATE models SET path = ?, held = 0, name = ?, creator = ?, license = ?, collection = ?, category = COALESCE(?, category),
        description = COALESCE(?, description), source_url = COALESCE(?, source_url), updated_at = datetime('now') WHERE id = ?`)
      .run(target, filing.name, creator ?? UNKNOWN_CREATOR, filing.license || null, filing.collection, filing.category || null, web.description ?? null, web.source_url ?? null, m.id)
    if (web.tags?.length && !meta.locks.tags) setTags(db, m.id, cleanTags([...(meta.tags ?? []), ...web.tags]))
    if (imageAdded) {
      db.prepare("INSERT INTO model_files (model_id, rel_path, ext, size, is_image, geometry_done, thumb) VALUES (?, ?, ?, ?, 1, 1, ?)")
        .run(m.id, imageName, picture!.ext, picture!.data.length, thumbKey(path.join(target, imageName!), picture!.data.length))
      refreshCover(db, m.id)
    }
    db.prepare("INSERT INTO identify_jobs (model_id, status, checked_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(model_id) DO UPDATE SET status = 'done', checked_at = excluded.checked_at, note = NULL").run(m.id)
    indexModel(db, m.id)
  })()
  if (target !== m.path) {
    pruneEmpty(path.dirname(m.path), path.resolve(config.identifyPath || config.libraryPath))
    pruneEmpty(path.dirname(m.path), path.resolve(config.libraryPath))
  }
  return { target, moved: target !== m.path, picture: imageAdded }
}

export function undoMove(id: number): boolean {
  const db = getDb()
  const mv = db.prepare("SELECT * FROM identify_moves WHERE id = ? AND undone_at IS NULL").get(id) as
    | { id: number; model_id: number; from_path: string; to_path: string; meta_before: string | null; image: string | null; was_held: number; name_before: string }
    | undefined
  if (!mv) return false
  const m = getModel(db, mv.model_id)
  if (!m || m.path !== mv.to_path) throw new Error("this model has moved since")
  if (mv.from_path !== mv.to_path) moveFolder(mv.to_path, mv.from_path)
  if (mv.meta_before === null) rmSync(metaPath(mv.from_path), { force: true })
  else writeFileSync(metaPath(mv.from_path), mv.meta_before)
  if (mv.image) rmSync(path.join(mv.from_path, mv.image), { force: true })
  db.transaction(() => {
    db.prepare("UPDATE identify_moves SET undone_at = datetime('now') WHERE id = ?").run(id)
    // The next scan reads the rest back from the folder.
    db.prepare("UPDATE models SET path = ?, held = ?, name = ? WHERE id = ?").run(mv.from_path, mv.was_held, mv.name_before, mv.model_id)
    if (mv.image) {
      db.prepare("DELETE FROM model_files WHERE model_id = ? AND rel_path = ?").run(mv.model_id, mv.image)
      refreshCover(db, mv.model_id)
    }
    // Not proposed again by the robot: someone said no.
    db.prepare("UPDATE identify_jobs SET status = 'skipped' WHERE model_id = ?").run(mv.model_id)
    indexModel(db, mv.model_id)
  })()
  if (mv.from_path !== mv.to_path) pruneEmpty(path.dirname(mv.to_path), path.resolve(config.libraryPath))
  return true
}

// ---------------------------------------------------------------- looking up

const today = () => new Date().toISOString().slice(0, 10)
const nextCall = new Map<string, number>()
interface SourceState { day?: string; used?: number; until?: number; error?: string }
export function sourceState(db: Database.Database, id: string): SourceState {
  const row = db.prepare("SELECT value FROM scan_state WHERE key = ?").get(`identify_${id}`) as { value: string } | undefined
  const s: SourceState = row ? JSON.parse(row.value) : {}
  return s.day === today() ? s : { ...s, day: today(), used: 0 }
}
function setState(db: Database.Database, id: string, s: SourceState) {
  db.prepare("INSERT INTO scan_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(`identify_${id}`, JSON.stringify(s))
}
export const clearErrors = (db: Database.Database) => { for (const s of SOURCES) setState(db, s.id, { ...sourceState(db, s.id), until: undefined, error: undefined }) }

/** One polite call: spaced out, counted, and the source rests when it complains. */
export async function ask(source: Source, text: string): Promise<Candidate[]> {
  const db = getDb()
  // Two robots share the search engine: each takes its turn before waiting for it.
  const turn = Math.max(Date.now(), nextCall.get(source.id) ?? 0)
  nextCall.set(source.id, turn + source.gapMs)
  if (turn > Date.now()) await new Promise((r) => setTimeout(r, turn - Date.now()))
  const state = sourceState(db, source.id)
  try {
    const found = await source.search(text, credential(db))
    setState(db, source.id, { day: today(), used: (state.used ?? 0) + 1 })
    return found.filter((c) => c.title && c.url)
  } catch (err) {
    const e = err instanceof SourceError ? err : new SourceError((err as Error).message)
    const refused = e.status === 401 || e.status === 403 || e.message === "json-disabled"
    const pause = refused ? 24 * 3600 : Math.min(Math.max(e.retryAfter, e.status === 429 ? 3600 : 600), 24 * 3600)
    setState(db, source.id, { day: today(), used: (state.used ?? 0) + 1, until: Date.now() + pause * 1000, error: refused && e.status ? "refused" : e.message })
    throw e
  }
}

export function availableSources(db: Database.Database): Source[] {
  return SOURCES.filter((s) => {
    const state = sourceState(db, s.id)
    return isReady(db, s) && (state.until ?? 0) < Date.now() && (state.used ?? 0) < s.perDay
  })
}

/** Creators already in the library, plus those that sign many names. */
export function knownCreators(db: Database.Database): string[] {
  const rows = db.prepare("SELECT DISTINCT creator FROM models WHERE creator NOT IN ('', ?) AND missing_since IS NULL").all(UNKNOWN_CREATOR) as Array<{ creator: string }>
  const names = db.prepare("SELECT name, license FROM models WHERE missing_since IS NULL").all() as Array<{ name: string; license: string | null }>
  return [...rows.map((r) => r.creator), ...recurringCreators(names)].filter((c) => known(c))
}
let cache: { at: number; creators: string[]; licenses: Map<string, string | null> } | null = null
function knowledge(db: Database.Database) {
  if (!cache || Date.now() - cache.at > 10 * 60_000) {
    cache = { at: Date.now(), creators: knownCreators(db), licenses: new Map(findLicenseIssues(db, true).map((l) => [l.license, l.suggestion])) }
  }
  return cache
}
export const forgetKnowledge = () => { cache = null }

/**
 * Mostly the same parts, byte for byte, as a model whose creator is known: same
 * creator. One part in common proves nothing: bundles hold a bit of everything.
 */
export function creatorFromTwin(db: Database.Database, m: ModelRow): string | null {
  type Part = { rel_path: string; ext: string; size: number }
  const partsOf = (id: number) => db.prepare("SELECT rel_path, ext, size FROM model_files WHERE model_id = ? AND is_image = 0 AND size > 0 ORDER BY size DESC").all(id) as Part[]
  const mine = partsOf(m.id), key = (p: Part) => p.ext + p.size, sum = (l: Part[]) => l.reduce((n, p) => n + p.size, 0)
  if (sum(mine) < 500_000) return null
  const seen = new Set<number>(), found = new Set<string>()
  for (const p of mine.slice(0, 4)) {
    const twins = db.prepare(`SELECT DISTINCT o.id, o.path, o.creator FROM model_files f JOIN models o ON o.id = f.model_id
      WHERE f.size = ? AND f.ext = ? AND o.id != ? AND o.missing_since IS NULL AND o.held = 0 LIMIT 8`).all(p.size, p.ext, m.id) as Array<{ id: number; path: string; creator: string | null }>
    for (const t of twins) {
      const who = known(t.creator)
      if (!who || seen.has(t.id)) continue
      seen.add(t.id)
      const theirs = partsOf(t.id), a = new Set(mine.map(key)), b = new Map(theirs.map((x) => [key(x), x]))
      const common = mine.filter((x) => b.has(key(x)))
      if (sum(common) < sum(mine) * 0.6 || sum(theirs.filter((x) => a.has(key(x)))) < sum(theirs) * 0.6) continue
      try { if (common.slice(0, 3).every((x) => content(path.join(m.path, x.rel_path)) === content(path.join(t.path, b.get(key(x))!.rel_path)))) found.add(who) } catch { /* moved in the meantime */ }
    }
  }
  return found.size === 1 ? [...found][0]! : null
}

/** What the folder alone says: creator written in the name, franchise known under another name. */
export function localIdentity(db: Database.Database, m: ModelRow): { creator: string | null; license: string; doubtful: boolean } {
  const { creators, licenses } = knowledge(db)
  const suggestion = m.license ? licenses.get(m.license) : undefined
  return {
    creator: known(m.creator) ?? creatorFromText(localOf(db, m), creators) ?? creatorFromText({ ...localOf(db, m), name: path.basename(m.path) }, creators)
      ?? creatorInside(localOf(db, m).files, creators) ?? creatorFromTwin(db, m),
    license: suggestion ?? m.license ?? "",
    doubtful: suggestion === null, // a counter (“235-250”), with nothing to put instead
  }
}

const GENERIC = /^(uncategorized|unknown.*|divers|to identify|downloads?|stl|[0-9a-f]{16,})$/i
export function filingFor(m: ModelRow, id: { creator: string; license: string }, title?: string): Filing {
  // “03 - Gambody” or “02 - DC” were sorting folders: useless once the creator has its own.
  const c = m.collection ?? ""
  const useless = !c || GENERIC.test(c) || /^\d\d - /.test(c) || normalize(c).replace(/^\d+ /, "").replace(/^collection /, "") === normalize(id.creator) || normalize(c).replace(/^\d+ /, "").replaceAll(" ", "") === normalize(id.license).replaceAll(" ", "")
  return { name: cleanTitle(title ?? "") || cleanName(m.name, { license: id.license, creator: id.creator, collection: c }), creator: id.creator, license: id.license, collection: useless ? "Uncategorized" : c }
}

export interface StepResult { modelId: number; status: "done" | "proposed" | "nothing" | "waiting"; note?: string }

const saveJob = (db: Database.Database, id: number, status: string, query: string | null, candidates: Scored[], proposed: Filing | null, note: string | null = null) =>
  db.prepare(`INSERT INTO identify_jobs (model_id, status, query, candidates_json, proposed_json, note, checked_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(model_id) DO UPDATE SET status = excluded.status, query = excluded.query, candidates_json = excluded.candidates_json, proposed_json = excluded.proposed_json, note = excluded.note, checked_at = excluded.checked_at`)
    .run(id, status, query, JSON.stringify(candidates), proposed ? JSON.stringify(proposed) : null, note)

/** Marks the results whose picture is one of the model's own. */
async function comparePhotos(db: Database.Database, m: ModelRow, found: Candidate[]) {
  const mine = db.prepare("SELECT rel_path FROM model_files WHERE model_id = ? AND is_image = 1 AND size > 0 ORDER BY instr(rel_path, '/') > 0, rel_path LIMIT 6").all(m.id) as Array<{ rel_path: string }>
  const with_ = found.filter((c) => c.image).slice(0, 40)
  if (!mine.length || !with_.length) return
  const own = (await Promise.all(mine.map((f) => prints(path.join(m.path, f.rel_path))))).flat()
  if (!own.length) return
  const queue = [...with_]
  const worker = async () => {
    for (let c; (c = queue.shift());) {
      const picture = await downloadImage(c.image!).catch(() => null)
      if (picture && samePhoto(own, await prints(picture.data))) c.same = true
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
}

/** Looks one model up. `auto`: certain matches are applied without asking. */
export async function identify(modelId: number, auto: boolean, text?: string): Promise<StepResult> {
  const db = getDb()
  const m = getModel(db, modelId)
  if (!m) return { modelId, status: "nothing" }
  if (auto && m.held) {
    const { separateHeap } = await import("./corrections")
    const made = separateHeap(db, m.id)
    if (made.length) {
      console.log(`[robot] ${m.name}: ${made.length} model(s) taken out of a bundle`)
      if (!getModel(db, modelId)) return { modelId, status: "done", note: "bundle" }
    }
  }
  const id = localIdentity(db, m)
  const local: Local = { ...localOf(db, m), creator: id.creator, license: id.doubtful ? null : id.license }
  const sources = availableSources(db)
  const query = text?.trim() || searchText(local)

  const found: Candidate[] = []
  let answered = 0
  if (query) {
    const results = await Promise.allSettled(sources.map((s) => ask(s, query)))
    for (const r of results) if (r.status === "fulfilled") { answered++; found.push(...r.value) }
  }
  await comparePhotos(db, m, found)
  let ranked = rank(local, found)
  // The best web pages: their preview card gives the artist and the picture.
  for (const c of ranked.slice(0, 3)) if (c.source === "web" && (!c.creator || !c.image)) Object.assign(c, await linkPreview(c).catch(() => c))
  await comparePhotos(db, m, ranked.slice(0, 3).filter((c) => !c.same))
  ranked = rank(local, ranked)

  const best = certain(local, ranked)
  const creator = id.creator ?? best?.creator ?? null
  const sure = !!creator && !id.doubtful && (best !== null || (m.held === 1 && id.creator !== null))
  // A name found on the web may also say which franchise it belongs to.
  const plain = !id.license || id.license === "Original"
  const license = (plain && best && licenseIn(best.title, [...knowledge(db).licenses.keys(), ...(db.prepare("SELECT DISTINCT license FROM models WHERE license > '' AND missing_since IS NULL").all() as Array<{ license: string }>).map((r) => r.license)])) || id.license
  const proposed = creator ? filingFor(m, { creator, license }, best?.title) : null

  if (sure && auto && (answered > 0 || sources.length === 0 || m.held === 1)) {
    const kept = m.held || !known(m.creator) ? {} : { name: m.name, creator: known(m.creator)!, collection: m.collection ?? "Uncategorized" }
    await applyIdentity(m.id, { ...proposed!, ...kept }, best, "robot")
    // Filed on its name alone: looked up again later when no source could answer.
    if (!best) answered ? saveJob(db, m.id, "nothing", query, ranked, null) : db.prepare("DELETE FROM identify_jobs WHERE model_id = ?").run(m.id)
    return { modelId, status: "done", note: best ? best.site : "local" }
  }
  if (answered === 0 && !proposed) return { modelId, status: "waiting" } // nobody could answer: try again later
  // A library model whose creator is known only lacks extras: it is not worth a question.
  const status = (ranked.length || proposed) && (m.held || !known(m.creator)) ? "proposed" : "nothing"
  saveJob(db, m.id, status, query, ranked, proposed)
  return { modelId, status }
}

/** Held models first, then unknown creators, then models with no picture or link. */
export function nextModel(db: Database.Database): number | null {
  const row = db.prepare(
    `SELECT m.id FROM models m LEFT JOIN identify_jobs j ON j.model_id = m.id
     WHERE m.missing_since IS NULL AND m.mesh_count > 0
       AND (j.model_id IS NULL OR (j.status = 'nothing' AND j.checked_at < datetime('now', '-60 days')))
       AND (m.held = 1 OR m.creator IS NULL OR m.creator IN ('', ?) OR m.source_url IS NULL)
     ORDER BY m.held DESC, (m.creator IS NULL OR m.creator IN ('', ?)) DESC, m.id DESC LIMIT 1`,
  ).get(UNKNOWN_CREATOR, UNKNOWN_CREATOR) as { id: number } | undefined
  return row?.id ?? null
}

/** Models set aside whose name already says everything: filed without any search. */
const unclear = new Set<number>()
export function nextLocal(db: Database.Database): number | null {
  const rows = db.prepare(`SELECT ${COLUMNS} FROM models m WHERE held = 1 AND missing_since IS NULL AND mesh_count > 0 AND NOT EXISTS (SELECT 1 FROM identify_jobs j WHERE j.model_id = m.id) ORDER BY id`).all() as ModelRow[]
  for (const m of rows) {
    if (unclear.has(m.id)) continue
    const id = localIdentity(db, m)
    if (id.creator && !id.doubtful) return m.id
    unclear.add(m.id)
  }
  return null
}

const RULES = "3"
/** The robot has learned something: models it could not name are looked at again. Refusals by hand stand. */
export function lookAgain(db: Database.Database) {
  const seen = db.prepare("SELECT value FROM scan_state WHERE key = 'identify_rules'").get() as { value: string } | undefined
  if (seen?.value === RULES) return
  db.prepare("DELETE FROM identify_jobs WHERE status IN ('nothing', 'proposed', 'failed') AND model_id IN (SELECT id FROM models WHERE held = 1 OR creator IS NULL OR creator IN ('', ?))").run(UNKNOWN_CREATOR)
  db.prepare("INSERT INTO scan_state (key, value) VALUES ('identify_rules', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(RULES)
}

/** Background loop, beside the geometry: one model at a time, only when switched on. */
/** Did the folder really say that? The filings made on its word alone since 0.9.0, weighed again without the twins. */
export function stillStands(db: Database.Database, v: { model_id: number; from_path: string; name_before: string | null }): boolean {
  const m = getModel(db, v.model_id)
  const filed = known(m?.creator)
  if (!m || !filed) return true
  const { creators } = knowledge(db)
  const local = { ...localOf(db, m), creator: null, collection: path.basename(path.dirname(v.from_path)), name: v.name_before ?? m.name }
  const said = creatorFromText(local, creators) ?? creatorFromText({ ...local, name: path.basename(v.from_path) }, creators) ?? creatorInside(local.files, creators)
  return !!said && sameCreator(said, filed)
}

export async function identifyLoop() {
  try {
    const { reviewFilings } = await import("./corrections")
    const n = reviewFilings(getDb())
    if (n) console.log(`[robot] ${n} filing(s) without enough proof undone`)
  } catch (err) { console.error("[robot] review:", (err as Error).message) }
  lookAgain(getDb())
  for (;;) {
    let pause = 15_000
    let current: number | null = null
    try {
      const db = getDb()
      const mode = getMode(db, "identify")
      const online = mode !== "off" && availableSources(db).length > 0
      const id = online ? nextModel(db) : mode === "auto" ? nextLocal(db) : null
      if (id !== null) {
        current = id
        const r = await identify(id, mode === "auto")
        pause = r.status === "waiting" ? 60_000 : 500
      }
    } catch (err) {
      console.error("[robot] identification:", (err as Error).message)
      // One impossible model (read-only folder…) must not block the queue.
      if (current !== null) saveJob(getDb(), current, "failed", null, [], null, (err as Error).message.slice(0, 300))
    }
    await new Promise((r) => setTimeout(r, pause))
  }
}
