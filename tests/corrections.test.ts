import { after, test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const base = mkdtempSync(path.join(tmpdir(), "atelier-corr-"))
const root = path.join(base, "parts"), waiting = path.join(base, "a-identifier")
process.env.ATELIER_LIBRARY_PATH = root
process.env.ATELIER_IDENTIFY_PATH = waiting
process.env.ATELIER_APPDATA = path.join(base, "appdata")
process.env.ATELIER_MODEL_DEPTH = "5"
delete process.env.ATELIER_LAYOUT
after(() => rmSync(base, { recursive: true, force: true }))
const { config } = await import("../robot/config")
const { scanLibrary } = await import("../robot/inventory")
const { applyCorrections, undoFalseCreators } = await import("../robot/corrections")
const { getDb } = await import("../shared/db")
const { cleanName, licenseIn } = await import("../shared/names")

const body = (seed: number, n = 30_000) => Buffer.alloc(n, `solid ${seed} `)
const put = (rel: string, c: Buffer | string = "x", dir = root) => { const f = path.join(dir, rel); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, c) }
const at = (rel: string): any => getDb().prepare("SELECT * FROM models WHERE path = ? AND missing_since IS NULL").get(path.join(root, rel))
let n = 0
async function correct(items: unknown[]) {
  const f = `.corrections/${++n}.json`
  put(f, JSON.stringify({ items }))
  utimesSync(path.join(root, f), new Date(0), new Date(0))
  await applyCorrections()
  return JSON.parse(readFileSync(path.join(root, `.corrections/${n}.result.json`), "utf8")).results
}

test("the waiting folder is the one of the settings", () => assert.equal(config.identifyPath, waiting))

test("names", () => {
  assert.equal(cleanName("Yoda from Gambody", { license: "Star Wars", creator: "Gambody" }), "Yoda")
  assert.equal(cleanName("Star Wars Qui Gon Jinn", { license: "Star Wars", creator: "CA3D Studios" }), "Qui Gon Jinn")
  assert.equal(cleanName("Jurassic Park 25th Anniversary", { license: "Jurassic Park" }), "Jurassic Park 25th Anniversary")
  assert.equal(cleanName("Red Sonja", { license: "Red Sonja" }), "Red Sonja")
  assert.equal(licenseIn("Caitlyn from Arcane", ["Marvel", "League of Legends"]), "League of Legends")
})

test("set, split, merge", async () => {
  put("figures/Original/Sanix3D/Uncategorized/Captain Price Call of Duty/a.stl", body(1))
  put("figures/Original/GR8Tech/Uncategorized/Inconnu/GR8 Ayla/a.stl", body(2)); put("figures/Original/GR8Tech/Uncategorized/Inconnu/Solo Leveling/b.stl", body(3)); put("figures/Original/GR8Tech/Uncategorized/Inconnu/info.txt")
  put("figures/Solo Leveling/GR8Tech/Uncategorized/Beru/c.stl", body(4))
  put("figures/Original/Jack Papper/Uncategorized/STL/p.stl", body(5)); put("figures/Original/Jack Papper/Uncategorized/Presupported/p.stl", body(6))
  put("figures/Marvel/Wicked/Uncategorized/Hulk/Renders/a.jpg"); put("figures/Marvel/Wicked/Uncategorized/Hulk/h.stl", body(7))
  put("figures/Marvel/Wicked/Uncategorized/Renders/a.jpg")
  await scanLibrary()
  assert.equal(at("figures/Marvel/Wicked/Uncategorized/Renders"), undefined) // pictures are no model
  const r = await correct([
    { op: "set", path: "figures/Original/Sanix3D/Uncategorized/Captain Price Call of Duty", license: "Call of Duty" },
    { op: "split", path: "figures/Original/GR8Tech/Uncategorized/Inconnu", items: { "Solo Leveling": { name: "Cha Hae-In", license: "Solo Leveling" } } },
    { op: "merge", paths: ["figures/Original/Jack Papper/Uncategorized/STL", "figures/Original/Jack Papper/Uncategorized/Presupported"], name: "Pepper" },
    { op: "set", path: "nowhere", license: "x" },
  ])
  assert.equal(at("figures/Call of Duty/Sanix3D/Uncategorized/Captain Price").license, "Call of Duty")
  assert.equal(at("figures/Original/GR8Tech/Uncategorized/GR8 Ayla").creator, "GR8Tech")
  assert.ok(at("figures/Solo Leveling/GR8Tech/Uncategorized/Cha Hae-In"))
  assert.equal(at("figures/Original/GR8Tech/Uncategorized/Inconnu"), undefined)
  assert.ok(existsSync(path.join(base, "_doublons/figures/Original/GR8Tech/Uncategorized/Inconnu/info.txt")))
  assert.deepEqual(readdirSync(path.join(root, "figures/Original/Jack Papper/Uncategorized/Pepper")).sort(), [".meta3d.json", "Presupported", "STL"])
  assert.equal(at("figures/Original/Jack Papper/Uncategorized/Pepper").mesh_count, 2)
  assert.equal(r[3].error, "model not found")
  const before = getDb().prepare("SELECT path, name, license, creator FROM models WHERE missing_since IS NULL ORDER BY path").all()
  await scanLibrary()
  assert.deepEqual(getDb().prepare("SELECT path, name, license, creator FROM models WHERE missing_since IS NULL ORDER BY path").all(), before)
})

test("exact copies go aside; a different file, or a figure of a bundle, stays", async () => {
  const full = "figures/DC Comics/KC Studio/Uncategorized/Joker"
  for (const [i, f] of ["1.4 Scale/head.stl", "1.4 Scale/arm.stl", "1.4 Scale/leg.stl", "1.6 Scale/head.stl", "1.6 Scale/x.stl", "1.6 Scale/y.stl", "1.6 Scale/z.stl"].entries()) put(`${full}/${f}`, body(10 + i, 40_000 + i))
  const part = "figures/KC Studio/Uncategorized/Joker/1.4 Scale"
  for (const [i, f] of ["head.stl", "arm.stl", "leg.stl"].entries()) put(`${part}/${f}`, body(10 + i, 40_000 + i))
  // Same sizes, other contents.
  for (const [i, f] of ["head.stl", "arm.stl", "leg.stl"].entries()) put(`figures/DC Comics/KC Studio/Uncategorized/Joker (2)/${f}`, body(90 + i, 40_000 + i))
  // A figure sold alone and in a bundle.
  for (let i = 0; i < 4; i++) { put(`figures/DC Comics/Sanix3D/Uncategorized/Superman/p${i}.stl`, body(30 + i, 50_000 + i)); put(`figures/DC Comics/Sanix3D/Uncategorized/Justice League/superman/p${i}.stl`, body(30 + i, 50_000 + i)) }
  for (let i = 0; i < 9; i++) put(`figures/DC Comics/Sanix3D/Uncategorized/Justice League/others/o${i}.stl`, body(40 + i, 60_000 + i))
  // The waiting copy is the fuller one: it takes the creator over.
  for (let i = 0; i < 3; i++) { put(`figures/Naruto/Azerama/Uncategorized/Konan/k${i}.stl`, body(60 + i, 70_000 + i)); put(`figures/Naruto/Unknown Creator/Anime Girls/Konan/k${i}.stl`, body(60 + i, 70_000 + i), waiting) }
  put("figures/Naruto/Unknown Creator/Anime Girls/Konan/base.stl", body(66, 70_009), waiting)
  await scanLibrary()
  const [{ copies }] = await correct([{ op: "duplicates" }])
  assert.deepEqual(copies.map((c: any) => path.relative(root, c.copy)).sort(), ["figures/KC Studio/Uncategorized/Joker/1.4 Scale", "figures/Naruto/Azerama/Uncategorized/Konan"])
  assert.ok(existsSync(path.join(base, "_doublons", part, "head.stl")))
  assert.ok(!existsSync(path.join(root, "figures/KC Studio")))
  assert.ok(at("figures/DC Comics/KC Studio/Uncategorized/Joker (2)") && at("figures/DC Comics/Sanix3D/Uncategorized/Superman"))
  const konan = getDb().prepare("SELECT * FROM models WHERE name = 'Konan' AND missing_since IS NULL").all() as any[]
  assert.deepEqual([konan.length, konan[0].creator, konan[0].held, konan[0].mesh_count], [1, "Azerama", 0, 4])
})

test("“Uncategorized” is no creator: the false identifications go back to the waiting folder", async () => {
  put("figures/Original/Unknown Creator/Uncategorized/Atsu/a.stl", body(70), waiting)
  put("home/Original/Uncategorized/Uncategorized/Vase/v.stl", body(71))
  await scanLibrary()
  assert.equal(at("home/Original/Uncategorized/Uncategorized/Vase").creator, "Inconnu")
  const { applyIdentity } = await import("../robot/identify")
  const id = (getDb().prepare("SELECT id FROM models WHERE name = 'Atsu'").get() as any).id
  await applyIdentity(id, { name: "Atsu", creator: "Uncategorized", license: "Original", collection: "Uncategorized" }, null, "robot")
  getDb().prepare("UPDATE models SET creator = 'Uncategorized' WHERE id = ?").run(id) // what 0.7.2 wrote
  assert.equal(undoFalseCreators(getDb()), 1)
  const m = getDb().prepare("SELECT * FROM models WHERE id = ?").get(id) as any
  assert.deepEqual([m.held, m.path], [1, path.join(waiting, "figures/Original/Unknown Creator/Uncategorized/Atsu")])
})

test("a corrections folder next to the library works too", async () => {
  put("figures/Marvel/Wicked/Uncategorized/Thor/t.stl", body(80)); await scanLibrary()
  put(".corrections/z.json", JSON.stringify({ items: [{ op: "set", path: "figures/Marvel/Wicked/Uncategorized/Thor", name: "Thor Bust" }] }), base)
  utimesSync(path.join(base, ".corrections/z.json"), new Date(0), new Date(0))
  await applyCorrections()
  assert.ok(at("figures/Marvel/Wicked/Uncategorized/Thor Bust"))
  assert.ok(existsSync(path.join(base, ".corrections/z.result.json")))
})

test("a character folder of a pack swallows nobody, and copies can be brought back", async () => {
  // “Batman”, a heap: six figures, some of them also filed on their own.
  for (let i = 0; i < 6; i++) put(`figures/DC Comics/Unknown Creator/02 - DC/Batman/b${i}.stl`, body(100 + i, 2_100_000 + i), waiting)
  put("figures/DC Comics/Unknown Creator/02 - DC/Catwoman/c.stl", body(101, 2_100_001), waiting)
  put("figures/DC Comics/Gambody/Uncategorized/Batman/c.stl", body(102, 2_100_002))
  // A true copy, known by its creator only on one side.
  for (let i = 0; i < 3; i++) { put(`figures/DC Comics/Unknown Creator/02 - DC/Flash/f${i}.stl`, body(110 + i, 80_000 + i), waiting); put(`figures/DC Comics/Gambody/Uncategorized/Flash Bust/f${i}.stl`, body(110 + i, 80_000 + i)) }
  put("figures/DC Comics/Unknown Creator/02 - DC/Flash/pic.stl", body(110, 80_000), waiting)
  await scanLibrary()
  const state = () => getDb().prepare("SELECT path, name, creator, license, held, mesh_count FROM models WHERE missing_since IS NULL ORDER BY path").all()
  const before = state()
  const [{ copies }] = await correct([{ op: "duplicates" }])
  assert.deepEqual(copies.map((c: any) => path.basename(c.copy)), ["Flash"])
  const [r] = await correct([{ op: "restore", path: String(n) }])
  assert.deepEqual([r.restored, r.errors], [1, []])
  assert.deepEqual(state(), before)
})

test("bringing back also gives the fuller one its former name", async () => {
  put("figures/Naruto/Azerama/Uncategorized/Ino/i0.stl", body(120, 2_200_000))
  for (let i = 0; i < 1; i++) put(`figures/Naruto/Unknown Creator/Anime Girls/Girl/i${i}.stl`, body(120 + i, 2_200_000 + i), waiting)
  put("figures/Naruto/Unknown Creator/Anime Girls/Girl/copy.stl", body(120, 2_200_000), waiting)
  for (let i = 0; i < 4; i++) { put(`figures/Naruto/Azerama/Uncategorized/Temari/t${i}.stl`, body(130 + i, 90_000 + i)); put(`figures/Naruto/Unknown Creator/Anime Girls/Fan/t${i}.stl`, body(130 + i, 90_000 + i), waiting) }
  put("figures/Naruto/Unknown Creator/Anime Girls/Fan/base.stl", body(135, 90_009), waiting)
  await scanLibrary()
  const state = () => getDb().prepare("SELECT path, name, creator, license, held FROM models WHERE missing_since IS NULL ORDER BY path").all()
  const before = state()
  const [{ copies }] = await correct([{ op: "duplicates" }])
  assert.ok(copies.some((c: any) => c.note && path.basename(c.copy) === "Temari"))
  const [r] = await correct([{ op: "restore", path: String(n) }])
  assert.deepEqual(r.errors, [])
  assert.deepEqual(state(), before)
})

test("two halves become one model, nothing is lost or overwritten", async () => {
  const D = "figures/Star Wars/Gambody/Uncategorized/"
  put(`${D}IG-11/FDM/a.stl`, body(200, 70_000)); put(`${D}IG-11/FDM/b.stl`, body(201, 70_001)); put(`${D}IG-11/photo.jpg`, "one")
  put(`${D}IG-11 (2)/FDM/a.stl`, body(200, 70_000)); put(`${D}IG-11 (2)/FDM/b.stl`, body(202, 70_001)); put(`${D}IG-11 (2)/fdm/c.stl`, body(203, 70_002)); put(`${D}IG-11 (2)/photo.jpg`, "two")
  put(`${D}IG-11 (2)/Other/x.stl`, body(204, 70_003)); put(`${D}Box/y.stl`, body(205, 70_004))
  await scanLibrary()
  const r = await correct([
    { op: "gather", path: `${D}Box`, from: `${D}IG-11 (2)`, sub: "Other" },
    { op: "gather", path: `${D}Box`, from: `${D}IG-11 (2)`, sub: "../IG-11" },
    { op: "gather", path: `${D}IG-11`, from: `${D}IG-11 (2)` },
  ])
  assert.equal(r[0].error, undefined); assert.ok(r[1].error); assert.equal(r[2].error, undefined)
  const has = (f: string) => existsSync(path.join(root, D, f))
  assert.ok(has("Box/x.stl") && has("IG-11/FDM/c.stl") && has("IG-11/IG-11 (2)/FDM/b.stl") && has("IG-11/IG-11 (2)/photo.jpg"))
  assert.equal(readFileSync(path.join(root, D, "IG-11/photo.jpg"), "utf8"), "one")
  assert.equal(r[2].already, 1)
  assert.ok(existsSync(path.join(base, "_doublons", D, "IG-11 (2)/FDM/a.stl")))
  assert.equal(at(`${D}IG-11`).mesh_count, 4)
  assert.equal(at(`${D}IG-11 (2)`), undefined)
})

test("a numbered sorting folder is no creator, even after the organizer went by", async () => {
  const { applyIdentity } = await import("../robot/identify")
  put("figures/DC Comics/Unknown Creator/02 - DC/Lobo/l.stl", body(210), waiting); await scanLibrary()
  const id = (getDb().prepare("SELECT id FROM models WHERE name = 'Lobo'").get() as any).id
  const { target } = await applyIdentity(id, { name: "Lobo", creator: "Someone", license: "DC Comics", collection: "Uncategorized" }, null, "robot")
  const later = path.join(root, "figures/DC Comics/02 - DC/Uncategorized/Lobo")
  mkdirSync(path.dirname(later), { recursive: true }); (await import("node:fs")).renameSync(target, later)
  getDb().prepare("UPDATE models SET path = ?, creator = '02 - DC' WHERE id = ?").run(later, id)
  assert.equal(undoFalseCreators(getDb()), 1)
  const m = getDb().prepare("SELECT * FROM models WHERE id = ?").get(id) as any
  assert.deepEqual([m.held, m.creator, m.path], [1, "Inconnu", path.join(waiting, "figures/DC Comics/Unknown Creator/02 - DC/Lobo")])
})

test("a heap of several creators is taken apart, a twin part names the creator", async () => {
  const { separateHeap } = await import("../robot/corrections")
  const { creatorFromTwin } = await import("../robot/identify")
  const H = "figures/Spawn/Unknown Creator/Games/Spawn"
  put("figures/Spawn/Sanix3D/Uncategorized/Violator/v.stl", body(300, 700_000)); put("figures/Spawn/Do3D/Uncategorized/Mask/m.stl", body(301))
  put(`${H}/Spawn Sanix3D/s.stl`, body(302), waiting); put(`${H}/Spawn by Do3D/d.stl`, body(303), waiting); put(`${H}/Angela STL/a.stl`, body(304), waiting)
  put("figures/Spawn/Unknown Creator/Games/Demon/x.stl", body(300, 700_000), waiting)
  await scanLibrary()
  const row = (name: string) => getDb().prepare("SELECT * FROM models WHERE name = ? AND held = 1 AND missing_since IS NULL").get(name) as any
  assert.equal(creatorFromTwin(getDb(), row("Demon")), "Sanix3D")
  assert.equal(creatorFromTwin(getDb(), row("Spawn")), null)
  const id = row("Spawn").id
  assert.equal(separateHeap(getDb(), id).length, 2)
  assert.ok(existsSync(path.join(waiting, H, "Angela STL/a.stl")))
  assert.equal((getDb().prepare("SELECT mesh_count FROM models WHERE id = ?").get(id) as any).mesh_count, 1)
  assert.deepEqual(getDb().prepare("SELECT creator FROM models WHERE license = 'Spawn' AND name LIKE 'Spawn%' AND held = 0 ORDER BY creator").all().map((r: any) => r.creator), ["Do3D", "Sanix3D"])
})

test("a model without a known creator can be filed", async () => {
  const { applyIdentity } = await import("../robot/identify")
  put("figures/Genshin Impact/Unknown Creator/Garage Kits/Eula/e.stl", body(320), waiting); await scanLibrary()
  const id = (getDb().prepare("SELECT id FROM models WHERE name = 'Eula'").get() as any).id
  await applyIdentity(id, { name: "Eula", creator: "", license: "Genshin Impact", collection: "Uncategorized" }, null, "user")
  const m = at("figures/Genshin Impact/Unknown Creator/Uncategorized/Eula")
  assert.deepEqual([m.held, m.creator], [0, "Inconnu"])
})

test("one part in common with a bundle proves nothing, and such a filing is undone", async () => {
  const { creatorFromTwin, applyIdentity } = await import("../robot/identify")
  const { reviewFilings } = await import("../robot/corrections")
  for (let i = 0; i < 5; i++) put(`figures/Vampirella/Sanix3D/Uncategorized/Heap/h${i}.stl`, body(400 + i, 900_000 + i))
  put("figures/Vampirella/Unknown Creator/Pack/Zatanna/z.stl", body(402, 900_002), waiting)
  put("figures/Vampirella/Unknown Creator/Pack/Helmet/helmet_by_do3d.stl", body(410, 900_100), waiting)
  put("figures/Vampirella/Do3D/Uncategorized/Other/o.stl", body(411))
  await scanLibrary()
  const row = (name: string) => getDb().prepare("SELECT * FROM models WHERE name = ? AND missing_since IS NULL").get(name) as any
  assert.equal(creatorFromTwin(getDb(), row("Zatanna")), null)
  const f = (name: string, creator: string) => ({ name, creator, license: "Vampirella", collection: "Uncategorized" })
  const z = row("Zatanna").id, h = row("Helmet").id
  await applyIdentity(z, f("Zatanna", "Sanix3D"), null, "robot"); await applyIdentity(h, f("Helmet", "Do3D"), null, "robot")
  getDb().prepare("DELETE FROM scan_state WHERE key = 'filings_reviewed'").run()
  getDb().prepare("UPDATE identify_moves SET at = '2026-12-27 15:00:00' WHERE model_id IN (?, ?)").run(z, h)
  assert.equal(reviewFilings(getDb()), 1)
  assert.deepEqual([row("Zatanna").held, row("Zatanna").creator, row("Helmet").held, row("Helmet").creator], [1, "Inconnu", 0, "Do3D"])
  assert.equal(reviewFilings(getDb()), 0)
})

test("a shop is no creator, a model can go back to the waiting folder", async () => {
  const { knownCreator } = await import("../shared/library")
  assert.deepEqual(["CGTrader", "Cults3D", "Hex3D"].map((c) => knownCreator(c)), [null, null, "Hex3D"])
  put("figures/Tron/CGTrader/Uncategorized/Bike - CGTrader/b.stl", body(420)); await scanLibrary()
  const [r] = await correct([{ op: "hold", path: "figures/Tron/CGTrader/Uncategorized/Bike - CGTrader", name: "Bike" }])
  assert.equal(r.error, undefined)
  const m = getDb().prepare("SELECT * FROM models WHERE name = 'Bike' AND missing_since IS NULL").get() as any
  assert.deepEqual([m.held, m.creator, m.path], [1, "Inconnu", path.join(waiting, "figures/Tron/Unknown Creator/Uncategorized/Bike")])
})

test("a pack is unpacked, a model in parts is not", async () => {
  const pack = "figures/Diablo/Unknown Creator/Games/Diablo"
  put(`${pack}/Diablo/Barbarian by Sanix3D/a.stl`, body(500), waiting); put(`${pack}/Diablo/Lilith/l.stl`, body(501), waiting)
  put("figures/Diablo/Unknown Creator/Games/Tyrael/FDM/a.stl", body(502), waiting); put("figures/Diablo/Unknown Creator/Games/Tyrael/SLA/a.stl", body(503), waiting)
  await scanLibrary()
  const [a, b] = await correct([{ op: "unpack", path: `../a-identifier/${pack}` }, { op: "unpack", path: "../a-identifier/figures/Diablo/Unknown Creator/Games/Tyrael" }])
  assert.equal(a.error, undefined); assert.equal(b.error, undefined)
  assert.equal(a.made.length, 2); assert.deepEqual(b.made, [])
  assert.ok(getDb().prepare("SELECT 1 FROM models WHERE name = 'Lilith' AND license = 'Diablo' AND missing_since IS NULL").get())
})

test("tidy moves leftovers, deletes no file, reports 3D work without a model", async () => {
  put("figures/Tron/readme.txt", "hello"); put("figures/Tron/lost.stl", body(600)); put("figures/Tron/Nobody/Uncategorized/Renders/a.jpg")
  put("figures/Tron/Gone/Uncategorized/Old/.meta3d.json", "{}")
  put("figures/Tron/Void/Uncategorized/.DS_Store"); mkdirSync(path.join(root, "figures/Tron/Void/Uncategorized/Nothing"), { recursive: true })
  put("functional/x/notes.txt", "mine"); put("figures/Tron/Slicer/Uncategorized/Job/plate.lys")
  const before = (getDb().prepare("SELECT COUNT(*) n FROM models WHERE missing_since IS NULL").get() as any).n
  const [r] = await correct([{ op: "tidy", skip: ["functional"] }])
  assert.equal(r.error, undefined)
  assert.ok(existsSync(path.join(root, "figures/Tron/lost.stl")) && r.loose.includes("figures/Tron/lost.stl"))
  assert.ok(existsSync(path.join(root, "figures/Tron/Slicer/Uncategorized/Job/plate.lys")))
  assert.ok(existsSync(path.join(root, "functional/x/notes.txt")))
  for (const f of ["readme.txt", "Nobody/Uncategorized/Renders/a.jpg", "Gone/Uncategorized/Old/.meta3d.json"]) {
    assert.ok(!existsSync(path.join(root, "figures/Tron", f)), f)
  }
  assert.ok(existsSync(path.join(base, "_restes/figures/Tron/readme.txt")))
  assert.ok(!existsSync(path.join(root, "figures/Tron/Void")))
  assert.equal((getDb().prepare("SELECT COUNT(*) n FROM models WHERE missing_since IS NULL").get() as any).n, before)
})

test("figures in pieces are put back together", async () => {
  const a = "a-identifier/figures/Avatar/Unknown Creator/Movies", b = "a-identifier/figures/Alien/Unknown Creator/Movies"
  put("figures/Avatar/Unknown Creator/Movies/Avatar/Avatar/a.stl", body(700), waiting); put("figures/Avatar/Unknown Creator/Movies/Avatar/Alien/Queen/tail.stl", body(701), waiting)
  put("figures/Avatar/Unknown Creator/Movies/Avatar/Alien/Queen/head.stl", body(702), waiting)
  put("figures/Alien/Unknown Creator/Movies/Alien/Queen/head.stl", body(702), waiting); put("figures/Alien/Unknown Creator/Movies/Alien/Queen/left.stl", body(703), waiting); put("figures/Alien/Unknown Creator/Movies/Alien/Queen/right.stl", body(703), waiting)
  await scanLibrary()
  const [r] = await correct([{ op: "assemble", figures: [
    { name: "Queen", license: "Alien", creator: "Sanix3D", files: [...["head", "left", "right"].map((n) => [`${b}/Alien/Queen/${n}.stl`, `${n}.stl`]), ...["tail", "head"].map((n) => [`${a}/Avatar/Alien/Queen/${n}.stl`, `${n}.stl`])] },
    { name: "Avatar", license: "Avatar", files: [[`${a}/Avatar/Avatar/a.stl`, "a.stl"], ["../../etc/passwd", "x"]] },
  ] }])
  assert.equal(r.error, undefined)
  assert.deepEqual([r.moved, r.copies, r.refused.length], [5, 1, 1])
  assert.equal(at("figures/Alien/Sanix3D/Uncategorized/Queen").mesh_count, 4)
  const held = getDb().prepare("SELECT * FROM models WHERE name = 'Avatar' AND missing_since IS NULL").all() as any[]
  assert.deepEqual(held.map((m) => [m.held, m.path]), [[1, path.join(waiting, "figures/Avatar/Unknown Creator/Uncategorized/Avatar")]])
  assert.ok(existsSync(path.join(base, "_doublons", a, "Avatar/Alien/Queen/head.stl")))
})

test("photos found elsewhere join a model, and the files of the models are listed", async () => {
  put("tabletop/Original/Maker/Pack/Emil/emil.stl", body(800)); await scanLibrary()
  for (const [f, n] of [["emil_01.jpg", 60], ["emil_02.jpg", 60], ["emil.stl", 800]] as const) {
    mkdirSync(path.join(base, "_restes/Pack"), { recursive: true }); writeFileSync(path.join(base, "_restes/Pack", f), f.endsWith("stl") ? body(n) : `photo ${f}`)
  }
  const [a, l] = await correct([
    { op: "adopt", path: "tabletop/Original/Maker/Pack/Emil", files: [["_restes/Pack/emil_01.jpg", "emil_01.jpg"], ["_restes/Pack/emil_02.jpg", "../out.jpg"], ["_restes/Pack/emil.stl", "copy.stl"], ["_restes/Pack/none.jpg", "none.jpg"]] },
    { op: "list", path: "parts/tabletop" },
  ])
  assert.deepEqual([a.error, a.moved, a.copies, a.absent.length, a.refused.length], [undefined, 1, 1, 1, 1])
  assert.ok(existsSync(path.join(base, "_restes/Pack/emil.stl")) && existsSync(path.join(base, "_restes/Pack/emil_02.jpg")))
  const mine = Object.entries(l.models).find(([k]) => k.endsWith("Pack/Emil")) as [string, Array<[string, number]>]
  assert.deepEqual(mine[1].map(([f]) => f).sort(), ["emil.stl", "emil_01.jpg"])
})

test("a part shared by two versions of a figure stays in both", async () => {
  const from = "a-identifier/figures/Dune/Unknown Creator/Pack/Worm"
  for (const v of ["FDM", "SLA"]) put(`figures/Dune/Unknown Creator/Pack/Worm/${v}/base.stl`, body(900), waiting)
  put("figures/Dune/Unknown Creator/Pack/Again/FDM/base.stl", body(900), waiting)
  await scanLibrary()
  const [r] = await correct([{ op: "assemble", figures: [{ name: "Worm", license: "Dune", creator: "Somebody", files: [
    [`${from}/FDM/base.stl`, "FDM/base.stl", "worm"], [`${from}/SLA/base.stl`, "SLA/base.stl", "worm"], [`${from.replace("Worm", "Again")}/FDM/base.stl`, "FDM/base.stl", "again"]] }] }])
  assert.deepEqual([r.error, r.moved, r.copies], [undefined, 2, 1])
  const [a] = await correct([{ op: "adopt", path: "figures/Dune/Somebody/Uncategorized/Worm", files: [[`_doublons/${from.replace("Worm", "Again")}/FDM/base.stl`, "SLS/base.stl"]] }])
  assert.deepEqual([a.error, a.moved], [undefined, 1])
})

test("parts lost in another model go back to theirs, copies aside", async () => {
  put("figures/Speedway/Somebody/Uncategorized/Cycle/FDM/wheel.stl", body(700))
  put("figures/Speedway/Somebody/Uncategorized/Cycle/FDM/seat.stl", body(710))
  put("figures/Speedway/Somebody/Uncategorized/Disc/Cycle/FDM/wheel.stl", body(700))
  put("figures/Speedway/Somebody/Uncategorized/Disc/Cycle/FDM/lamp.stl", body(720))
  put("figures/Speedway/Somebody/Uncategorized/Disc/disc.stl", body(730))
  put("figures/Speedway/Somebody/Uncategorized/Lost/wheel.stl", body(700))
  await scanLibrary()
  const from = "parts/figures/Speedway/Somebody/Uncategorized"
  const [r] = await correct([{ op: "adopt", path: "figures/Speedway/Somebody/Uncategorized/Cycle", files: [
    [`${from}/Disc/Cycle/FDM/wheel.stl`, "FDM/wheel.stl"], [`${from}/Disc/Cycle/FDM/lamp.stl`, "FDM/lamp.stl"], [`${from}/Lost/wheel.stl`, "FDM/wheel.stl"]] }])
  assert.deepEqual([r.error, r.moved, r.copies, r.refused], [undefined, 1, 2, []])
  const models = getDb().prepare("SELECT path FROM models WHERE missing_since IS NULL AND path LIKE '%/Speedway/%' ORDER BY path").all() as Array<{ path: string }>
  assert.deepEqual(models.map((m) => path.basename(m.path)), ["Cycle", "Disc"])
})

test("the figures of a bundle join their collection", async () => {
  put("tabletop/Original/Somebody/Uncategorized/Bundle/01 Caves/Enemies/Troll/32mm/troll.stl", body(800))
  put("tabletop/Original/Somebody/Uncategorized/Bundle/01 Caves/Enemies/Rat/32mm/rat.stl", body(810))
  await scanLibrary()
  const from = "parts/tabletop/Original/Somebody/Uncategorized/Bundle/01 Caves/Enemies"
  const [r] = await correct([{ op: "assemble", figures: ["Troll", "Rat"].map((name) => ({ name, license: "Original", creator: "Somebody", category: "tabletop", collection: "Caves", files: [[`${from}/${name}/32mm/${name.toLowerCase()}.stl`, `32mm/${name.toLowerCase()}.stl`]] as Array<[string, string]> })) }])
  assert.deepEqual([r.error, r.placed, r.refused], [undefined, ["parts/tabletop/Original/Somebody/Caves/Troll", "parts/tabletop/Original/Somebody/Caves/Rat"], []])
})

test("supported versions leave the models, never the last thing to print", async () => {
  const a = "parts/figures/Resin/Somebody/Uncategorized/Knight", b = "parts/figures/Resin/Somebody/Uncategorized/Only"
  put("figures/Resin/Somebody/Uncategorized/Knight/STL/body.stl", body(900))
  put("figures/Resin/Somebody/Uncategorized/Knight/Presupport/body.stl", body(910))
  put("figures/Resin/Somebody/Uncategorized/Knight/Presupport/body.lys", body(920))
  put("figures/Resin/Somebody/Uncategorized/Only/Presupport/body.stl", body(930))
  await scanLibrary()
  const [r] = await correct([{ op: "aside", to: "_presupported", files: [`${a}/Presupport/body.stl`, `${a}/Presupport/body.lys`, `${a}/none.stl`, `${b}/Presupport/body.stl`, "../out.stl"] }])
  assert.deepEqual([r.error, r.moved, r.absent, r.refused], [undefined, 2, [`${a}/none.stl`, "../out.stl"], [`${b}/Presupport/body.stl: nothing else to print`]])
  assert.ok(existsSync(path.join(base, "_presupported", a, "Presupport/body.lys")))
  assert.ok(!existsSync(path.join(base, a, "Presupport")))
  assert.ok(existsSync(path.join(base, b, "Presupport/body.stl")))
  const [bad] = await correct([{ op: "aside", to: "../elsewhere", files: [`${a}/STL/body.stl`] }])
  assert.ok(bad.error)
  assert.ok(existsSync(path.join(base, a, "STL/body.stl")))
})

test("a vase among the figures goes to the house", async () => {
  put("figures/Original/Somebody/Uncategorized/Shell Vase/vase.stl", body(940))
  await scanLibrary()
  const [r] = await correct([{ op: "set", path: "figures/Original/Somebody/Uncategorized/Shell Vase", category: "home" }])
  assert.equal(r.error, undefined)
  assert.ok(existsSync(path.join(base, "parts/home/Original/Somebody/Uncategorized/Shell Vase/vase.stl")))
})

const { nextChore } = await import("../robot/chores")
const { askFor, measured, activity } = await import("../shared/chores")
const { saysSupported, spareSupports } = await import("../shared/supports")
const AdmZip = (await import("adm-zip")).default
const one = (rel: string) => getDb().prepare("SELECT * FROM models WHERE path = ?").get(path.join(base, rel)) as any
const last = () => getDb().prepare("SELECT * FROM chores WHERE kind != 'measure' ORDER BY id DESC LIMIT 1").get() as any
async function chore(kind: any, payload: object) { askFor(getDb(), kind, payload); while (await nextChore()); return last() }

test("what says supported, and what only sounds like it", () => {
  for (const f of ["Presupport/STL/head.stl", "STL PS/head.stl", "nom_head_supported.stl", "Supports/arm.stl", "Lychee pre-supported/a.lys"]) assert.equal(saysSupported(f), true, f)
  for (const f of ["Unsupported/head.stl", "Presupported/no supports/head.stl", "Not Supported/a.stl"]) assert.equal(saysSupported(f), false, f)
  for (const f of ["wheel_support.stl", "Arlecchino/head.stl", "phone_support_v2.stl", "caps/top.stl"]) assert.equal(saysSupported(f), null, f)
  const files = ["STL/head.stl", "STL/arm.stl", "Presupport/head_supported.stl", "Presupport/arm_supported.stl", "Presupport/plinth_supported.stl", "Presupport/all.lys"].map((rel_path) => ({ rel_path, size: 1 }))
  assert.deepEqual(spareSupports(files).map((f) => f.rel_path), ["Presupport/head_supported.stl", "Presupport/arm_supported.stl", "Presupport/all.lys"])
  assert.deepEqual(spareSupports(files.slice(2)), []) // all it has
})

test("asked from the page: supports leave, archives open, what is set aside can be emptied", async () => {
  const at = "figures/Chores/Somebody/Uncategorized"
  put(`${at}/Mage/STL/head.stl`, body(1000))
  put(`${at}/Mage/Presupport/head_supported.stl`, body(1010))
  const zip = new AdmZip()
  zip.addFile("parts/leg.stl", Buffer.from(body(1020)))
  mkdirSync(path.join(root, at, "Packed"), { recursive: true })
  writeFileSync(path.join(root, at, "Packed", "packed.zip"), zip.toBuffer())
  put(`${at}/Broken/broken.zip`, "not a zip")
  await scanLibrary()
  const mage = one(`parts/${at}/Mage`), packed = one(`parts/${at}/Packed`), broken = one(`parts/${at}/Broken`)
  assert.equal(packed.completeness, "archive")

  assert.equal((await chore("supports", { ids: [mage.id] })).note, "1")
  assert.ok(existsSync(path.join(base, "_presupported/parts", at, "Mage/Presupport/head_supported.stl")))
  assert.ok(existsSync(path.join(root, at, "Mage/STL/head.stl")))

  assert.equal((await chore("open", { id: packed.id })).status, "done")
  assert.ok(existsSync(path.join(root, at, "Packed/packed/parts/leg.stl")))
  assert.ok(existsSync(path.join(base, "_restes/parts", at, "Packed/packed.zip")))
  assert.equal(one(`parts/${at}/Packed`).mesh_count, 1)
  assert.equal((await chore("open", { id: broken.id })).status, "failed")
  assert.ok(existsSync(path.join(root, at, "Broken/broken.zip")))

  assert.equal(measured(getDb())!.folders["_presupported"]!.files >= 1, true)
  assert.equal((await chore("empty", { folder: "parts" })).status, "failed")
  assert.equal((await chore("empty", { folder: "../parts" })).status, "failed")
  assert.ok(existsSync(path.join(root, at, "Mage/STL/head.stl")))
  assert.equal((await chore("empty", { folder: "_presupported" })).status, "done")
  assert.ok(!existsSync(path.join(base, "_presupported/parts")))
  assert.equal(activity(getDb()), null)
})

test("a batch stopped half-way goes on where it was", async () => {
  const at = "figures/Resume/Somebody/Uncategorized"
  put(`${at}/One/a.stl`, body(1100)); put(`${at}/Two/a.stl`, body(1110))
  await scanLibrary()
  const file = path.join(base, ".corrections/half.json")
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ items: ["One", "Two"].map((n) => ({ op: "set", path: `${at}/${n}`, name: `${n} more` })) }))
  utimesSync(file, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000))
  writeFileSync(file.replace(".json", ".result.json"), JSON.stringify({ finished: false, resumable: true, results: [{ op: "set", path: `${at}/One` }] }))
  await applyCorrections()
  assert.ok(existsSync(path.join(root, at, "One")) && existsSync(path.join(root, at, "Two more")))
  const report = JSON.parse(readFileSync(file.replace(".json", ".result.json"), "utf8"))
  assert.deepEqual([report.finished, report.results.length], [true, 2])
})

test("a model moved to another shelf stays there, whatever its old sheet says", async () => {
  put("figures/Original/Somebody/Uncategorized/Old Lamp/lamp.stl", body(1200))
  put("figures/Original/Somebody/Uncategorized/Old Lamp/model.json", JSON.stringify({ schema: 1, nom: "Old Lamp", categorie: "figures" }))
  await scanLibrary()
  await correct([{ op: "set", path: "figures/Original/Somebody/Uncategorized/Old Lamp", category: "home" }])
  assert.equal(one("parts/home/Original/Somebody/Uncategorized/Old Lamp").category, "home")
  await scanLibrary()
  assert.equal(one("parts/home/Original/Somebody/Uncategorized/Old Lamp").category, "home")
})
