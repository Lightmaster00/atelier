import { after, test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const base = mkdtempSync(path.join(tmpdir(), "atelier-"))
const root = path.join(base, "parts")
mkdirSync(root)
process.env.ATELIER_LIBRARY_PATH = root
process.env.ATELIER_APPDATA = path.join(base, "appdata")
delete process.env.ATELIER_LAYOUT
delete process.env.ATELIER_MODEL_DEPTH
after(() => rmSync(base, { recursive: true, force: true }))

const { scanLibrary } = await import("../robot/inventory")
const { computeGeometry } = await import("../robot/previews")
const { fieldsFromPath, parseLayout, targetSegments } = await import("../robot/layout")
const { parseSheet } = await import("../robot/sheet")
const { extractFromFolderName } = await import("../robot/licenses")
const { getDb } = await import("../shared/db")
const { buildFilter, groups, countStates, lacks } = await import("../shared/library")
const { findDuplicates, findLicenseIssues, suggestCreators } = await import("../shared/cleanup")

const STL = "solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 0 20 5\nendloop\nendfacet\nendsolid a\n"
function put(rel: string, content: string | Buffer = STL) {
  const p = path.join(root, rel)
  mkdirSync(path.dirname(p), { recursive: true })
  writeFileSync(p, content)
}
const sheet = (o: object) => JSON.stringify({ schema: 1, ...o })
const model = (rel: string): any => getDb().prepare("SELECT * FROM models WHERE path = ?").get(path.join(root, rel))
const search = (q: Record<string, string>) => {
  const { where, params, order } = buildFilter(q)
  return (getDb().prepare(`SELECT m.name FROM models m WHERE ${where} ORDER BY ${order}`).all(...params) as any[]).map((r) => r.name)
}

const PIKA = "figures/Pokémon/Unknown Creator/03 - Gambody/Pikachu"
const NAMI = "figures/CA3D/Divers/Nami (One Piece)"

test("five levels with model.json and the classic four levels live together", async () => {
  put(`${PIKA}/body.stl`)
  put(`${PIKA}/Supported/arm.stl`)
  put(`${PIKA}/render.jpg`, "x")
  put(`${PIKA}/model.json`, sheet({ nom: "Pikachu", licence: "Pokémon", categorie: "figures", createur: "Unknown Creator", collection: "03 - Gambody", type: "Chibi", personnages: ["Pikachu"], tags: ["souris"], tags_en: ["mouse", "Souris"], source_url: "javascript:alert(1)" }))
  put(`${NAMI}/body.stl`)
  const stats = await scanLibrary()
  assert.equal(stats.models, 2)
  const p = model(PIKA)
  assert.deepEqual([p.license, p.creator, p.collection, p.name, p.type, p.character_name], ["Pokémon", "Inconnu", "03 - Gambody", "Pikachu", "Chibi", "Pikachu"])
  assert.equal(p.source_url, null)
  const n = model(NAMI)
  assert.deepEqual([n.license, n.creator, n.collection, n.name], ["One Piece", "CA3D", "Divers", "Nami"])
})

test("files in sub-folders keep their full path and their variant; the sheet is not a part", () => {
  const files = getDb().prepare("SELECT f.rel_path, v.name AS variant FROM model_files f JOIN variants v ON v.id = f.variant_id WHERE f.model_id = ? ORDER BY 1").all(model(PIKA).id) as any[]
  assert.deepEqual(files, [
    { rel_path: "Supported/arm.stl", variant: "Supported" },
    { rel_path: "body.stl", variant: "Racine" },
    { rel_path: "render.jpg", variant: "Racine" },
  ])
  for (const f of files) assert.ok(existsSync(path.join(root, PIKA, f.rel_path)))
})

test("a manual correction survives the next scans", async () => {
  const { writeMetaLocked } = await import("../robot/meta")
  writeMetaLocked(path.join(root, PIKA), { license: "Corrected", tags: [] })
  await scanLibrary()
  assert.equal(model(PIKA).license, "Corrected")
  assert.equal(getDb().prepare("SELECT COUNT(*) AS n FROM model_tags WHERE model_id = ?").get(model(PIKA).id).n, 0)
  writeMetaLocked(path.join(root, PIKA), { license: "Pokémon", tags: ["souris"] })
  await scanLibrary()
})

test("an unchanged model does not rewrite its .meta3d.json", async () => {
  const p = path.join(root, PIKA, ".meta3d.json")
  const before = statSync(p).mtimeMs
  await new Promise((r) => setTimeout(r, 20))
  await scanLibrary()
  assert.equal(statSync(p).mtimeMs, before)
})

test("print queue entries keep their variant after a scan", async () => {
  const db = getDb()
  const { id } = model(PIKA)
  const v = db.prepare("SELECT id FROM variants WHERE model_id = ? AND name = 'Supported'").get(id) as any
  db.prepare("INSERT INTO print_queue (model_id, variant_id) VALUES (?, ?)").run(id, v.id)
  await scanLibrary()
  assert.equal((db.prepare("SELECT variant_id FROM print_queue").get() as any).variant_id, v.id)
})

test("geometry is computed apart from the scan, then kept", async () => {
  const db = getDb()
  const count = () => (db.prepare("SELECT COUNT(*) AS n FROM model_files WHERE bbox_json IS NOT NULL").get() as any).n
  assert.equal(count(), 0)
  assert.deepEqual(await computeGeometry(5000), { done: 3, left: 0 })
  await scanLibrary()
  assert.equal(count(), 3)
})

test("a removed model is hidden and comes back with its id; an empty share hides nothing", async () => {
  const { id } = model(NAMI)
  renameSync(path.join(root, NAMI), path.join(base, "away"))
  assert.equal((await scanLibrary()).missing, 1)
  assert.deepEqual(search({}), ["Pikachu"])
  renameSync(path.join(base, "away"), path.join(root, NAMI))
  await scanLibrary()
  assert.equal(model(NAMI).id, id)
  assert.equal(search({}).length, 2)

  renameSync(root, `${root}-off`)
  mkdirSync(root)
  await assert.rejects(scanLibrary(), /not mounted/)
  rmSync(root, { recursive: true })
  renameSync(`${root}-off`, root)
  assert.equal(search({}).length, 2)
})

test("orphan .meta3d.json files are listed without breaking the next scan", async () => {
  put("figures/old/.meta3d.json", "{}")
  await scanLibrary()
  await scanLibrary()
  assert.deepEqual((getDb().prepare("SELECT path FROM meta_orphans").all() as any[]).map((r) => path.relative(root, r.path)), ["figures/old/.meta3d.json"])
})

test("search: several words, tags, special characters", () => {
  assert.deepEqual(search({ q: "gambody pikachu" }), ["Pikachu"])
  assert.deepEqual(search({ q: "souris" }), ["Pikachu"])
  assert.deepEqual(search({ q: "na" }), ["Nami"])
  assert.equal(search({ q: "O'Neil 100%_\\" }).length, 0)
  for (const q of ['"', "a-b OR (", "%", "NEAR(", "'; DROP"]) assert.doesNotThrow(() => search({ q }))
  assert.deepEqual(search({ q: "%" }), [])
  assert.deepEqual(search({ creator: "__none__" }), ["Pikachu"])
  assert.deepEqual(search({ tag: "SOURIS" }), ["Pikachu"])
})

test("clean-up: creators, licenses, duplicates", async () => {
  const big = Buffer.alloc(150_000)
  const add = (rel: string, o: object, file: Buffer | string = STL) => { put(`${rel}/a.stl`, file); put(`${rel}/model.json`, sheet(o)) }
  add("figures/Pokémon/Gambody/X/Dracaufeu", { licence: "Pokémon", createur: "Gambody" }, big)
  add("figures/Pokémon/Unknown Creator/X/Dracaufeu", { licence: "Pokémon" }, big)
  add("figures/Kanto/Unknown Creator/X/Wicked Witch", { licence: "Kanto" })
  add("figures/Oz/Wicked/X/Tin Man", { licence: "Oz", createur: "Wicked" })
  add("figures/300/Unknown Creator/X/Leonidas - Wicked", { licence: "300" })
  add("tabletop/235-250/Unknown Creator/X/Swamp", { licence: "235-250" })
  add("figures/constructor/Unknown Creator/X/Proto", { licence: "constructor" })
  await scanLibrary()
  const db = getDb()
  const c = suggestCreators(db)
  assert.deepEqual(c.suggestions.map((s) => [s.value, s.models.map((m) => m.name)]).sort(), [["Gambody", ["Pikachu"]], ["Wicked", ["Leonidas - Wicked"]]])
  assert.deepEqual(findLicenseIssues(db).map((l) => [l.license, l.suggestion, l.reason]), [["235-250", null, "counter"]], "Kanto was merged into Pokémon by the scan")
  const d = findDuplicates(db)
  assert.equal(d.length, 1)
  assert.equal(d[0]!.models.length, 2)
  db.prepare("INSERT INTO cleanup_ignored VALUES ('duplicate', ?)").run(d[0]!.key)
  assert.equal(findDuplicates(db).length, 0)
})

test("arrivals follow the levels of the library and stay inside it", () => {
  assert.deepEqual(targetSegments({ category: "figures", license: "Pokémon", creator: "X", collection: "Y", name: "Mew" }), ["figures", "Pokémon", "X", "Y", "Mew"])
  assert.deepEqual(targetSegments({ category: "..", creator: "../..", collection: "Y", name: "a/b" }), ["-", "Unknown License", "..-..", "Y", "a-b"])
})

test("layouts, sheets and counters", () => {
  assert.equal(parseLayout("category/creator"), null)
  assert.equal(parseLayout("category/category/model"), null)
  assert.deepEqual(fieldsFromPath(["fig", "Oz", "Me", "C", "M"], parseLayout("category/creator/collection/model")!).license, "Oz")
  assert.equal(parseSheet("[]"), null)
  assert.equal(parseSheet("{oops"), null)
  for (const n of ["Swamp (235-250)", "Vase (2)", "Vase (v2)"]) assert.deepEqual(extractFromFolderName(n), {})
  assert.equal(extractFromFolderName("Leon (Resident Evil 2)").license, "Resident Evil 2")
})

test("the 0.1 database is migrated with its search index", async () => {
  const { default: Database } = await import("better-sqlite3")
  const { ensureLibrary } = await import("../shared/library")
  const db = new Database(":memory:")
  db.exec(`CREATE TABLE models (id INTEGER PRIMARY KEY, path TEXT UNIQUE, name TEXT, license TEXT, character_name TEXT, creator TEXT, collection TEXT, updated_at TEXT);
           CREATE TABLE model_files (id INTEGER PRIMARY KEY, model_id INTEGER, rel_path TEXT, ext TEXT, size INTEGER, is_image INTEGER DEFAULT 0);
           CREATE VIRTUAL TABLE models_fts USING fts5(model_id UNINDEXED, title, license, character_name, tokenize = 'trigram');
           INSERT INTO models (id, path, name, creator, updated_at) VALUES (7, '/x', 'Dragon', 'Gambody', '2026-01-01');`)
  ensureLibrary(db)
  ensureLibrary(db) // idempotent
  assert.equal((db.prepare("SELECT rowid AS id FROM models_fts WHERE models_fts MATCH 'gambody'").get() as any).id, 7)
  assert.equal((db.prepare("SELECT added_at FROM models").get() as any).added_at, "2026-01-01")
})

test("library page: folders, families and pictures", () => {
  const db = getDb()
  const licenses = groups(db, "license", { nsfw: "hide" })
  const pokemon = licenses.find((g) => g.value === "Pokémon")!
  assert.equal(pokemon.universe, "games")
  assert.ok(pokemon.count >= 2 && licenses.every((g, i) => i === 0 || licenses[i - 1]!.count >= g.count))
  assert.ok(pokemon.cover, "a model with a photo stands for the folder")
  const total = db.prepare("SELECT COUNT(*) AS n FROM models WHERE missing_since IS NULL AND held = 0 AND nsfw = 0").get() as { n: number }
  assert.equal(licenses.reduce((n, g) => n + g.count, 0), total.n)
  assert.deepEqual(search({ license: "Pokémon", universe: "comics" }), [])
})

test("complete, without a photo, to finish: every model is in one state only", () => {
  const db = getDb()
  const put = db.prepare("INSERT INTO models (path, name, category, license, creator, mesh_count, completeness, manual_status, cover) VALUES (?, ?, 'states', ?, ?, ?, ?, ?, ?)")
  const rows: Array<[string, string | null, string | null, number, string, string | null, string | null, string, string[]]> = [
    ["whole", "Marvel", "Wicked", 3, "non vérifié", null, "abc", "complete", []],
    ["no picture", "Marvel", "Wicked", 3, "non vérifié", null, null, "nophoto", ["photo"]],
    ["nobody", "Marvel", "Inconnu", 3, "non vérifié", null, "abc", "todo", ["creator"]],
    ["nowhere", null, "Wicked", 3, "non vérifié", null, "abc", "todo", ["license"]],
    ["gap", "Marvel", "Wicked", 3, "probablement incomplet", null, "abc", "todo", ["parts"]],
    ["gap but printed", "Marvel", "Wicked", 3, "probablement incomplet", "imprime_avec_succes", "abc", "complete", []],
    ["closed", "Marvel", "Wicked", 0, "archive", null, null, "todo", ["archive", "photo"]],
  ]
  for (const [name, license, creator, meshes, completeness, manual, cover] of rows) put.run(`/states/${name}`, name, license, creator, meshes, completeness, manual, cover)
  assert.deepEqual(countStates(db, { category: "states", state: "todo" }), { complete: 2, nophoto: 1, todo: 4 })
  for (const [name, , , , , , , state, missing] of rows) {
    assert.ok(search({ category: "states", state }).includes(name), `${name}: ${state}`)
    assert.deepEqual(lacks(db.prepare("SELECT * FROM models WHERE path = ?").get(`/states/${name}`) as any), missing)
  }
  assert.equal(search({ category: "states", state: "toString" }).length, 7)
  db.prepare("DELETE FROM models WHERE category = 'states'").run()
})
