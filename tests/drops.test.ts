import { after, test } from "node:test"
import assert from "node:assert/strict"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import AdmZip from "adm-zip"
import sharp from "sharp"

const base = mkdtempSync(path.join(tmpdir(), "atelier-drops-"))
const root = path.join(base, "parts"), arrivals = path.join(base, "arrivee")
mkdirSync(root); mkdirSync(arrivals)
process.env.ATELIER_LIBRARY_PATH = root
process.env.ATELIER_ARRIVEE_PATH = arrivals
process.env.ATELIER_APPDATA = path.join(base, "appdata")
process.env.ATELIER_MODEL_DEPTH = "5"
delete process.env.ATELIER_LAYOUT
after(() => rmSync(base, { recursive: true, force: true }))

const { scanLibrary } = await import("../robot/inventory")
const { organize, organizeModel, planModel, undoOrganize, finishOrganize } = await import("../robot/organize")
const { processDrops, watchArrivals, dropFolder, resumeDrops } = await import("../robot/drops")
const { ensureThumb, makeCovers } = await import("../robot/thumbs")
const { getDb } = await import("../shared/db")
const { cleanStem, renamePlan } = await import("../shared/file-names")
const { collectionLabel } = await import("../shared/names")
const { dropName, licenseFromText } = await import("../shared/guess")

const stl = (n = 1) => `solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex ${n} 0 0\nvertex 0 20 5\nendloop\nendfacet\nendsolid a\n`
function put(file: string, content: string | Buffer = stl()) { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, content) }
const lib = (rel: string) => path.join(root, rel)
const at = (rel: string): any => getDb().prepare("SELECT * FROM models WHERE path = ?").get(lib(rel))
const files = (id: number) => (getDb().prepare("SELECT rel_path FROM model_files WHERE model_id = ? ORDER BY 1").all(id) as any[]).map((f) => f.rel_path)
const lastDrop = (): any => getDb().prepare("SELECT * FROM drops ORDER BY id DESC LIMIT 1").get()
const photo = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: "#884422" } }).jpeg().toBuffer()
async function upload(name: string, content: Record<string, string | Buffer>, options = {}) {
  const id = Number(getDb().prepare("INSERT INTO drops (name, status, options_json) VALUES (?, 'waiting', ?)").run(name, JSON.stringify(options)).lastInsertRowid)
  for (const [f, c] of Object.entries(content)) put(path.join(dropFolder(id), f), c)
  await processDrops()
  return getDb().prepare("SELECT * FROM drops WHERE id = ?").get(id) as any
}

const MARVEL = "figures/Marvel/CA3D Studios"

test("file names: lowercase, underscores, no signature, other alphabets kept", () => {
  assert.equal(cleanStem("CA3D Studios - Left Arm (v2)", "CA3D Studios"), "left_arm_v2")
  assert.equal(cleanStem("Épée_Gauche"), "epee_gauche")
  assert.equal(cleanStem("ルフィ 頭"), "ルフィ_頭")
  assert.equal(cleanStem("Gambody", "Gambody"), "gambody")
  assert.deepEqual(renamePlan(["Body.STL", "body.stl", "notes.txt"], (e) => e === ".stl"), [["Body.STL", "body_2.stl"]])
  assert.deepEqual(renamePlan(["Body.obj", "Body.mtl"], () => true), [])
  assert.deepEqual(renamePlan(["A/Left Arm.stl", "A/left-arm.stl"], () => true), [["A/Left Arm.stl", "A/left_arm.stl"], ["A/left-arm.stl", "A/left_arm_2.stl"]])
})

test("the organizer files, renames, and can be undone to the letter", async () => {
  const raw = `${MARVEL}/03 - CA3D Studios/Hulk - CA3D Studios SFW`
  put(lib(`${raw}/Hulk_Body.STL`), stl(1)); put(lib(`${raw}/Supported/Left Arm.stl`), stl(2)); put(lib(`${raw}/Cover.JPG`), photo); put(lib(`${raw}/readme.txt`), "x")
  const sheet = JSON.stringify({ nom: "Hulk - CA3D Studios SFW", licence: "Marvel", createur: "CA3D Studios", collection: "03 - CA3D Studios", pieces: [{ fichier: "Hulk_Body.STL" }, { fichier: "Supported/Left Arm.stl" }] })
  put(lib(`${raw}/model.json`), sheet)
  put(lib(`${MARVEL}/Divers/Thor/thor.stl`), stl(3))
  await scanLibrary()
  const { id, cover } = at(raw)
  assert.ok(cover)
  const r = await organize(5000)
  assert.deepEqual([r.changed, r.left], [1, 0])
  const target = `${MARVEL}/Uncategorized/Hulk`
  assert.equal(at(target).id, id)
  assert.equal(at(target).cover, cover) // the thumbnail survives the new name
  assert.deepEqual(files(id), ["cover.jpg", "hulk_body.stl", "readme.txt", "Supported/left_arm.stl"].sort())
  assert.ok(existsSync(lib(`${target}/Supported/left_arm.stl`)))
  assert.ok(!existsSync(lib(`${MARVEL}/03 - CA3D Studios`)))
  assert.deepEqual(JSON.parse(readFileSync(lib(`${target}/model.json`), "utf8")).pieces, [{ fichier: "hulk_body.stl" }, { fichier: "Supported/left_arm.stl" }])
  // Stable: a new scan changes nothing.
  await scanLibrary()
  assert.equal((await organize(5000)).changed, 0)

  undoOrganize((getDb().prepare("SELECT id FROM organize_moves WHERE model_id = ?").get(id) as any).id)
  assert.deepEqual(readdirSync(lib(raw)).sort(), [".meta3d.json", "Cover.JPG", "Hulk_Body.STL", "Supported", "model.json", "readme.txt"].sort())
  assert.equal(readFileSync(lib(`${raw}/model.json`), "utf8"), sheet)
  await scanLibrary()
  assert.equal((await organize(5000)).changed, 0) // left alone from now on
  assert.equal(at(raw).id, id)
})

test("two models never end in one folder, and SFW / NSFW still tells them apart", async () => {
  for (const v of ["Gamora NSFW", "Gamora SFW", "Gamora - CA3D Studios"]) put(lib(`${MARVEL}/Divers/${v}/${v}.stl`), stl(v.length + 10))
  await scanLibrary(); await organize(5000)
  const names = readdirSync(lib(`${MARVEL}/Divers`)).filter((n) => n.startsWith("Gamora")).sort()
  assert.equal(names.length, 3)
  assert.ok(names.includes("Gamora") && names.some((n) => /SFW$/.test(n)))
  await scanLibrary()
  assert.equal((await organize(5000)).changed, 0)
})

test("a crash in the middle: half-renamed files get their names back, a moved folder is recorded", async () => {
  const from = `${MARVEL}/Divers/Loki - CA3D Studios`
  put(lib(`${from}/Loki Head.stl`), stl(40)); put(lib(`${from}/Loki Tail.stl`), stl(41))
  await scanLibrary()
  const id = at(from).id, plan = planModel(id)!
  const journal = () => getDb().prepare("INSERT INTO organize_moves (model_id, from_path, to_path, files_json, status) VALUES (?, ?, ?, ?, 'pending')").run(id, plan.from, plan.to, JSON.stringify(plan.files))
  journal()
  renameSync(path.join(plan.from, plan.files[0]![0]), path.join(plan.from, plan.files[0]![1]))
  finishOrganize()
  assert.ok(existsSync(lib(`${from}/Loki Head.stl`)))
  journal()
  for (const [a, b] of plan.files) renameSync(path.join(plan.from, a), path.join(plan.from, b))
  renameSync(plan.from, plan.to)
  finishOrganize()
  assert.equal(at(`${MARVEL}/Divers/Loki`).id, id)
  assert.deepEqual(files(id), ["loki_head.stl", "loki_tail.stl"])
})

test("an existing file or folder is never overwritten: everything goes back", async () => {
  const from = `${MARVEL}/Divers/Drax - CA3D Studios`
  put(lib(`${from}/Drax Body.stl`), stl(50))
  await scanLibrary()
  put(lib(`${from}/drax_body.stl`), "someone put this here since the scan")
  assert.throws(() => organizeModel(at(from).id), /already there/)
  assert.deepEqual(readdirSync(lib(from)).sort(), [".meta3d.json", "Drax Body.stl", "drax_body.stl"])
  assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM organize_moves WHERE status = 'pending'").get() as any).n, 0)
})

test("names of dropped files", () => {
  assert.equal(dropName("naruto-sage-mode-1234567.zip"), "naruto sage mode")
  assert.equal(dropName("1699999999999-Baby Groot - 2014307.zip"), "Baby Groot")
  assert.equal(licenseFromText("Naruto sage mode", ["Naruto", "Marvel"], []), "Naruto")
  assert.equal(licenseFromText("remote control", ["Control"], []), null)
  assert.equal(licenseFromText("Hulk gris", [], [{ name: "Hulk", license: "Marvel" }]), "Marvel")
})

test("a dropped archive is opened, named, filed, renamed and indexed", async () => {
  const zip = new AdmZip()
  zip.addFile("Pack/Iron Man - CA3D Studios/Iron Man Head.STL", Buffer.from(stl(60)))
  zip.addFile("Pack/Iron Man - CA3D Studios/Render 1.png", await sharp(photo).png().toBuffer())
  zip.addFile("__MACOSX/._x", Buffer.from("x"))
  const d = await upload("iron-man-marvel-998877.zip", { "iron-man-marvel-998877.zip": zip.toBuffer() })
  assert.equal(d.status, "done", d.note)
  const m = getDb().prepare("SELECT * FROM models WHERE id = ?").get(d.model_id) as any
  assert.deepEqual([m.path, m.license, m.creator], [lib(`${MARVEL}/Uncategorized/Iron Man`), "Marvel", "CA3D Studios"])
  assert.deepEqual(files(m.id), ["iron_man_head.stl", "render_1.png"])
  assert.ok(!existsSync(dropFolder(d.id)))
  // The same files again, under another name.
  const again = await upload("autre nom", { "x/head.stl": stl(60) })
  assert.deepEqual([again.status, again.model_id], ["duplicate", m.id])
  assert.ok(existsSync(path.join(dropFolder(again.id), "x/head.stl")))
  // Nothing hidden gets indexed.
  await scanLibrary()
  assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM models WHERE path LIKE '%.depot%'").get() as any).n, 0)
})

test("loose files, chosen names, unknown creator, several models in one folder", async () => {
  const d = await upload("piece.stl", { "piece.stl": stl(70) }, { name: "Support mural", creator: "Moi" })
  const m = getDb().prepare("SELECT * FROM models WHERE id = ?").get(d.model_id) as any
  assert.deepEqual([m.name, m.creator, m.license], ["Support mural", "Moi", null])
  const pack = await upload("Pack", { "Pack/Chaise/chaise.stl": stl(71), "Pack/Table/table.stl": stl(72), "Pack/lisez.txt": "x" }, { split: true })
  assert.deepEqual([pack.status, JSON.parse(pack.note)], ["done", { added: 2, known: 0 }])
  const empty = await upload("photos", { "a.jpg": photo })
  assert.deepEqual([empty.status, empty.note], ["failed", "empty"])
  const broken = await upload("x.zip", { "x.zip": "not a zip" })
  assert.deepEqual([broken.status, broken.note], ["failed", "archive"])
  assert.ok(existsSync(path.join(dropFolder(broken.id), "x.zip")))
})

test("arrival folder: waits for the end of the copy, keeps archives apart", async () => {
  put(path.join(arrivals, "Rocket Raccoon.stl"), stl(80)); put(path.join(arrivals, "Rocket Raccoon.jpg"), photo)
  assert.equal(watchArrivals(), 0)
  put(path.join(arrivals, "Rocket Raccoon.stl"), stl(8000)) // still being written
  assert.equal(watchArrivals(), 0)
  assert.equal(watchArrivals(), 1)
  assert.equal(watchArrivals(), 0)
  await processDrops()
  assert.equal(lastDrop().status, "done", lastDrop().note)
  assert.deepEqual(files(lastDrop().model_id), ["rocket_raccoon.jpg", "rocket_raccoon.stl"])
  assert.deepEqual(readdirSync(arrivals), [])

  const zip = new AdmZip(); zip.addFile("a.stl", Buffer.from(stl(81)))
  put(path.join(arrivals, "Nebula.zip"), zip.toBuffer())
  watchArrivals(); watchArrivals(); await processDrops()
  assert.equal(lastDrop().status, "done")
  assert.deepEqual(readdirSync(path.join(arrivals, "_integrated")), ["Nebula.zip"])
  // Already in the library: the source stays where it is and is not taken again.
  cpSync(path.join(arrivals, "_integrated/Nebula.zip"), path.join(arrivals, "Nebula bis.zip"))
  watchArrivals(); watchArrivals(); await processDrops()
  assert.equal(lastDrop().status, "duplicate")
  assert.equal(watchArrivals() + watchArrivals(), 0)
  assert.ok(existsSync(path.join(arrivals, "Nebula bis.zip")))
})

test("a drop interrupted by a restart starts again", async () => {
  const id = Number(getDb().prepare("INSERT INTO drops (name, status) VALUES ('Mantis', 'working')").run().lastInsertRowid)
  put(path.join(root, ".depot", `${id}.model`, "mantis.stl"), stl(90))
  resumeDrops(); await processDrops()
  assert.equal(lastDrop().status, "done", lastDrop().note)
})

test("thumbnails are small, made once, and refuse any other address", async () => {
  await makeCovers(20_000)
  const { cover } = at(`${MARVEL}/Uncategorized/Iron Man`)
  const file = (await ensureThumb(cover))!
  const { width, format } = await sharp(file).metadata()
  assert.deepEqual([width, format], [480, "webp"])
  assert.equal(await ensureThumb("../../etc/passwd"), null)
  assert.equal(await ensureThumb("0".repeat(40)), null)
})

test("a collection named after its creator or its license is no collection", () => {
  assert.equal(collectionLabel("Collection 3DMomoji", { creator: "3DMomoji", license: "Naruto" }), null)
  assert.equal(collectionLabel("Pack Marvel", { creator: "Wicked", license: "Marvel" }), null)
  assert.equal(collectionLabel("Collection d'hiver", { creator: "Wicked", license: "Marvel" }), "Collection d'hiver")
})
