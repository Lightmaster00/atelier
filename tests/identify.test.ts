import { after, test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"

const base = mkdtempSync(path.join(tmpdir(), "atelier-identify-"))
const root = path.join(base, "parts"), aside = path.join(base, "a-identifier")
process.env.ATELIER_LIBRARY_PATH = root
process.env.ATELIER_APPDATA = path.join(base, "appdata")
process.env.ATELIER_LAYOUT = "category/license/creator/collection/model"

// The three sites and the search engine, played by one local server.
const answers: { status: number; asked: Array<{ url: string; auth?: string; body: string }>; json: Record<string, unknown> } = { status: 200, asked: [], json: {} }
const server = createServer(async (req, res) => {
  let body = ""
  for await (const c of req) body += c
  answers.asked.push({ url: req.url!, auth: req.headers.authorization, body })
  const key = req.url!.split("?")[0]!.split("/")[1]!
  res.writeHead(answers.status, { "content-type": "application/json" }).end(JSON.stringify(answers.json[key] ?? {}))
})
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
process.env.ATELIER_CULTS_URL = `${local}/graphql`
process.env.ATELIER_MMF_URL = local
process.env.ATELIER_THINGIVERSE_URL = local
after(() => { server.close(); rmSync(base, { recursive: true, force: true }) })

const rules = await import("../shared/identify")
const sources = await import("../robot/sources")
const robot = await import("../robot/identify")
const { scanLibrary } = await import("../robot/inventory")
const { writeMetaLocked } = await import("../robot/meta")
const { buildFilter } = await import("../shared/library")
const { getDb, setSetting } = await import("../shared/db")

const mesh = "v 0 0 0\nv 10 0 0\nv 0 10 0\nv 0 0 10\nf 1 3 2\nf 1 2 4\nf 2 3 4\nf 1 4 3\n"
function put(dir: string, rel: string, sheet?: Record<string, unknown>) {
  const p = path.join(dir, rel)
  mkdirSync(p, { recursive: true })
  writeFileSync(path.join(p, "part.obj"), mesh)
  if (sheet) writeFileSync(path.join(p, "model.json"), JSON.stringify(sheet))
}
const L = (name: string, over: object = {}) => ({ name, creator: null, license: null, collection: null, files: [], ...over })
const C = (title: string, creator?: string, over: object = {}) => ({ source: "cults", site: "Cults3D", title, url: `https://cults3d.com/${encodeURIComponent(title + creator)}`, creator, ...over })
const byName = (n: string) => getDb().prepare("SELECT * FROM models WHERE name = ? AND missing_since IS NULL").get(n) as any

test("certain only with proof", () => {
  const sure = (l: any, ...c: any[]) => rules.certain(l, rules.rank(l, c))
  // The folder names the artist and the title agrees.
  assert.equal(sure(L("Chun-Li - Gambody", { license: "Street Fighter" }), C("Chun-Li 3D Printing Figurine", "Gambody"))?.creator, "Gambody")
  // A bare character name matches hundreds of pages: never certain.
  assert.equal(sure(L("Superman", { license: "DC Comics" }), C("Superman", "SomeArtist", { tags: ["dc comics"] })), null)
  assert.equal(sure(L("Catwoman STL"), C("Catwoman", "A"), C("Catwoman", "B")), null)
  // A long precise title about the right franchise is.
  const nurse = L("Tomoe Gozen summer swimsuit", { license: "Fate" })
  assert.equal(sure(nurse, C("Tomoe Gozen Summer Swimsuit - Fate", "Artist"))?.creator, "Artist")
  // …unless two artists sell the same thing.
  assert.equal(sure(nurse, C("Tomoe Gozen Summer Swimsuit Fate", "Artist"), C("Fate Tomoe Gozen summer swimsuit", "Other")), null)
  // Another artist than the one already known is a conflict, not an answer.
  assert.equal(sure(L("Chun-Li", { creator: "Sanix", license: "Street Fighter" }), C("Chun-Li", "Gambody")), null)
})

test("creators read in names and collections", () => {
  const known = ["Gambody", "3DMomoji", "Wicked", "Hex3D"]
  assert.equal(rules.creatorFromText(L("Spock - Gambody"), known), "Gambody")
  assert.equal(rules.creatorFromText(L("Spock", { collection: "03 - Gambody" }), known), "Gambody")
  assert.equal(rules.creatorFromText(L("3DMomoji - Narmaya SFW"), known), "3DMomoji")
  assert.equal(rules.creatorFromText(L("Wicked Witch"), known), null)
  assert.equal(rules.creatorFromText(L("Cleopatra CA3D"), [...known, "CA3D Studios"]), "CA3D Studios")
  assert.equal(rules.creatorFromText(L("Do3D Crane Gauntlet"), [...known, "Do3D"]), "Do3D")
  assert.equal(rules.creatorFromText(L("MammothFactory Hoard"), [...known, "Mammoth Factory"]), "Mammoth Factory")
  const many = [...Array(6)].map((_, i) => ({ name: `Hero ${i} - Sanix`, license: "Marvel" }))
  assert.deepEqual(rules.recurringCreators([...many, ...many.map((m) => ({ name: m.name.replace("Sanix", "Marvel"), license: "Marvel" }))]), ["Sanix"])
})

test("names safe on every system", () => {
  assert.equal(rules.folderName("Rebel: Scum? A/B\\C."), "Rebel Scum A B C")
  assert.equal(rules.folderName("../.."), "-")
  assert.equal(rules.cleanTitle("Goku ・ Cults"), "Goku")
})

test("search results: model pages of known sites only", () => {
  const r = rules.fromSearchResult({ url: "https://www.printables.com/model/1-pug", title: "Pug by Alice | Download free STL model | Printables.com" })
  assert.deepEqual([r?.title, r?.creator, r?.site], ["Pug", "Alice", "Printables"])
  assert.equal(rules.fromSearchResult({ url: "https://www.gambody.com/3d-models/chun-li", title: "Chun-Li" })?.creator, "Gambody")
  for (const url of ["https://evil.com/cults3d.com/x", "https://cults3d.com.evil.com/abcd", "https://cults3d.com/en/search?q=x", "https://www.printables.com/", "javascript:alert(1)"]) assert.equal(rules.fromSearchResult({ url, title: "x" }), null, url)
})

test("real search engine answers", () => {
  const read = (url: string, title: string, content = "") => rules.fromSearchResult({ url, title, content })
  const show = (r: any) => r && [r.title, r.creator]
  assert.deepEqual(show(read("https://cults3d.com/en/3d-model/art/knitted-kakashi", "Knitted Kakashi・ STL File for 3D printing・Cults", "Download this STL Model for 3D printer made by Papermoon3d. Design also available in 3MF.")), ["Knitted Kakashi", "Papermoon3d"])
  assert.deepEqual(show(read("https://makerworld.com/en/models/1556158-tree-sentinel-elden-ring-inspired", "Tree Sentinel Elden Ring Inspired - Free 3D Print Model - MakerWorld", "Download this free 3D print file designed by FlmanCreates. “The living rampart”")), ["Tree Sentinel Elden Ring Inspired", "FlmanCreates"])
  assert.deepEqual(show(read("https://www.myminifactory.com/object/3d-print-at-rex-jurassic-wars-81161", "3D Printable AT-REX - Jurassic Wars by Quentin Machiels")), ["AT-REX - Jurassic Wars", "Quentin Machiels"])
  assert.deepEqual(show(read("https://thangs.com/designer/Fotis%20Mint/3d-model/Darth%20Sidious%20Bust-961313", "Darth Sidious Bust (Pre-Supported) - 3D model by Fotis Mint on ...")), ["Darth Sidious Bust (Pre-Supported)", "Fotis Mint"])
  assert.deepEqual(show(read("https://www.cgtrader.com/3d-print-models/miniatures/figurines/lucca-chrono-trigger-f48d72be", "Lucca - Chrono Trigger | 3D Print Model - CGTrader")), ["Lucca - Chrono Trigger", undefined])
  assert.equal(read("https://www.printables.com/model/478792-at-rex-jurassic-wars/related", "AT-REX - Jurassic Wars by Kiou | Download free STL model")?.url, "https://www.printables.com/model/478792-at-rex-jurassic-wars")
  // Lists, profiles, and the prints of someone who is not the artist.
  for (const url of ["https://cults3d.com/en/tags/maelle", "https://cults3d.com/en/users/CarlosE/3d-models", "https://cults3d.com/en/design-collections/Moustache-Minis/rg-company-heroes", "https://makerworld.com/en/search/models?keyword=kakashi", "https://makerworld.com/en/collections/5068060-chrono-trigger", "https://www.printables.com/tag/kakashi", "https://www.cgtrader.com/3d-print-models/boba-fett", "https://www.myminifactory.com/prints/3d-print-at-rex-jurassic-wars-12550", "https://carlosedu.gumroad.com/"]) assert.equal(read(url, "x"), null, url)
  // Renamed or translated since: the address still carries the name of the folder.
  const walker = read("https://cults3d.com/en/3d-model/game/printable-fully-articulated-atst-walker-with-instructions", "Star Wars ATST Walker - Ready to print - with instructions - Cults3D", "Download this STL Model for 3D printer made by mochiczuki. The model you can see")!
  const folder = L("Printable Fully Articulated Atst Walker with Instructions", { license: "Star Wars" })
  assert.equal(rules.certain(folder, rules.rank(folder, [walker]))?.creator, "mochiczuki")
})

test("preview cards and robots.txt", () => {
  const html = `<meta property="og:title" content="Goku &amp; Vegeta ・ Cults"><meta property="og:image" content="https://img/x.jpg"><script type="application/ld+json">{"@type":"Product","brand":{"name":"Bob"}}</script>`
  const card = sources.readCard(html, C("x", undefined, { url: "https://cults3d.com/en/3d-model/x" }))
  assert.deepEqual([card.title, card.creator, card.image], ["Goku & Vegeta", "Bob", "https://img/x.jpg"])
  const txt = "User-agent: Bad\nDisallow: /\n\nUser-agent: *\nDisallow: /private\nAllow: /private/ok\nDisallow: /*.php$\n"
  assert.deepEqual(["/a", "/private/x", "/private/ok/1", "/x.php"].map((p) => sources.robotsAllow(txt, p)), [true, false, true, false])
})

test("addresses never lead back home", async () => {
  for (const u of ["http://93.184.215.14/a.png", "https://127.0.0.1/a.png", "https://192.168.1.1/", "https://[::1]/", "https://[::ffff:192.168.1.1]/", "https://169.254.169.254/", "https://93.184.215.14:8443/", "file:///etc/passwd"]) assert.equal(await sources.isPublic(u), false, u)
  assert.equal(await sources.isPublic("https://93.184.215.14/a.png"), true)
  assert.equal(sources.imageExt(Buffer.from("<html>".padEnd(300))), null)
})

test("each source is read in its own format, and a refusal rests it", async () => {
  const db = getDb()
  assert.equal(robot.availableSources(db).length, 0)
  for (const [k, v] of Object.entries({ cults_user: "me", cults_key: "secret", mmf_key: "k", thingiverse_token: "t", searxng_url: local })) setSetting(db, k, v)
  answers.json = {
    graphql: { data: { creationsSearchBatch: { results: [{ name: "Goku", url: "https://cults3d.com/en/goku", creator: { nick: "bob" }, illustrationImageUrl: "https://i/1.jpg", tags: ["dbz"] }] } } },
    api: { items: [{ name: "Goku", url: "https://www.myminifactory.com/object/1", designer: { username: "ann" }, images: [{ large: { url: "https://i/2.jpg" } }], description: "d" }] },
    search: { hits: [{ name: "Goku", public_url: "https://www.thingiverse.com/thing:1", creator: { name: "tom" }, thumbnail: "https://i/3.jpg" }], results: [{ url: "https://www.printables.com/model/2-goku", title: "Goku by Eve | Printables.com" }, { url: "https://example.com/x", title: "no" }] },
  }
  const found = await Promise.all(sources.SOURCES.map((s) => robot.ask(s, "goku")))
  assert.deepEqual(found.map((f) => f.map((c) => c.creator)), [["bob"], ["ann"], ["tom"], ["Eve"]])
  assert.equal(answers.asked.find((a) => a.url === "/graphql")!.auth, `Basic ${Buffer.from("me:secret").toString("base64")}`)
  answers.status = 401
  await assert.rejects(robot.ask(sources.SOURCES[2]!, "x"))
  answers.status = 200
  assert.deepEqual([robot.sourceState(db, "thingiverse").error, robot.availableSources(db).some((s) => s.id === "thingiverse")], ["refused", false])
  robot.clearErrors(db)
  assert.equal(robot.availableSources(db).length, 4)
  for (const k of ["cults_user", "cults_key", "mmf_key", "thingiverse_token", "searxng_url"]) setSetting(db, k, "")
})

test("a certain match is filed, with its sheet, and can be undone", async () => {
  const db = getDb()
  put(root, "figures/Marvel/Gambody/Uncategorized/Hulk")
  put(aside, "figures/Star Trek/Unknown Creator/03 - Gambody/Spock - Gambody", { nom: "Spock - Gambody", createur: "Unknown Creator", collection: "03 - Gambody", licence: "Star Trek", categorie: "figures" })
  put(aside, "figures/DC Comics/Unknown Creator/02 - DC/Superman")
  await scanLibrary()
  assert.equal(byName("Spock - Gambody").held, 1)
  const { where, params } = buildFilter({})
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM models m WHERE ${where}`).get(...params) as any).n, 1, "models set aside stay out of the library")

  setSetting(db, "mmf_key", "k")
  const image = "https://93.184.215.14/spock.png"
  answers.json = { api: { items: [{ name: "Spock Bust", url: "https://www.myminifactory.com/object/9", designer: { name: "Gambody" }, images: [{ is_primary: true, large: { url: image } }], description: "Live long", tags: ["star trek"] }] } }
  const real = globalThis.fetch
  globalThis.fetch = (async (u: any, i: any) => (String(u) === image ? new Response(Buffer.concat([Buffer.from([0x89]), Buffer.from("PNG"), Buffer.alloc(300)])) : real(u, i))) as typeof fetch
  robot.forgetKnowledge()
  const id = byName("Spock - Gambody").id
  try { assert.equal((await robot.identify(id, true)).status, "done") } finally { globalThis.fetch = real }

  const target = path.join(root, "figures/Star Trek/Gambody/Uncategorized/Spock Bust")
  assert.deepEqual(readdirSync(target).sort(), [".meta3d.json", "cover_web.png", "model.json", "part.obj"])
  assert.equal(existsSync(path.join(aside, "figures/Star Trek")), false, "emptied folders are removed")
  await scanLibrary()
  const m = byName("Spock Bust")
  assert.deepEqual([m.id, m.held, m.creator, m.license, m.collection, m.description, m.source_url], [id, 0, "Gambody", "Star Trek", "Uncategorized", "Live long", "https://www.myminifactory.com/object/9"], "same model, and a new scan keeps what was found")

  // “Superman” alone: a question, no move.
  answers.json = { api: { items: [{ name: "Superman", url: "https://www.myminifactory.com/object/3", designer: { name: "Zed" } }] } }
  const s = byName("Superman")
  assert.equal((await robot.identify(s.id, true)).status, "proposed")
  assert.equal(byName("Superman").path, s.path)

  const move = db.prepare("SELECT id FROM identify_moves WHERE model_id = ?").get(id) as any
  assert.equal(robot.undoMove(move.id), true)
  const back = path.join(aside, "figures/Star Trek/Unknown Creator/03 - Gambody/Spock - Gambody")
  assert.deepEqual(readdirSync(back).sort(), [".meta3d.json", "model.json", "part.obj"])
  assert.equal(JSON.parse(readFileSync(path.join(back, ".meta3d.json"), "utf8")).web, undefined)
  await scanLibrary()
  assert.deepEqual([byName("Spock - Gambody").id, byName("Spock - Gambody").held], [id, 1])
  assert.equal(robot.undoMove(move.id), false)
  setSetting(db, "mmf_key", "")
})

test("filing never overwrites, reuses folders whatever their case, and respects what was typed", async () => {
  const db = getDb()
  put(aside, "figures/Star Wars/Unknown Creator/09 - Star Wars/hulk")
  await scanLibrary()
  const id = byName("hulk").id
  const done = await robot.applyIdentity(id, { name: "HULK", creator: "gambody", license: "marvel", collection: "uncategorized" }, null, "user")
  assert.equal(done.target, path.join(root, "figures/Marvel/Gambody/Uncategorized/HULK (2)"), "“HULK” would collide with “Hulk” on a Mac")
  assert.ok(existsSync(path.join(root, "figures/Marvel/Gambody/Uncategorized/Hulk/part.obj")))

  mkdirSync(path.join(root, "figures/Clair Obscur: Expedition 33"), { recursive: true })
  assert.equal(robot.destination({ category: "figures", path: "" }, { name: "Lune", creator: "Me", license: "Clair Obscur: Expedition 33", collection: "" }), path.join(root, "figures/Clair Obscur: Expedition 33/Me/-/Lune"))
  put(aside, "figures/Star Wars/Unknown Creator/X/Leia")
  writeMetaLocked(path.join(aside, "figures/Star Wars/Unknown Creator/X/Leia"), { creator: "Me" })
  await scanLibrary()
  const leia = await robot.applyIdentity(byName("Leia").id, { name: "Leia Organa", creator: "Other", license: "Star Wars", collection: "../../../../etc" }, null, "robot")
  assert.ok(leia.target.startsWith(path.join(root, "figures/Star Wars/Me/")) && leia.target.endsWith("Leia Organa"), leia.target)
  assert.throws(() => robot.moveFolder(root, path.join(root, "x")))
})

test("without any source, names that say it all are still filed", async () => {
  const db = getDb()
  put(aside, "figures/Dune/Unknown Creator/Misc/Worm - Gambody")
  put(aside, "tabletop/235-250/Cast N Play/Uncategorized/Swamp (235-250)")
  put(aside, "figures/FF10/3Dmoonn/Uncategorized/Yuna (FF10)")
  await scanLibrary()
  robot.forgetKnowledge()
  const names: string[] = []
  for (let id = robot.nextLocal(db); id !== null; id = robot.nextLocal(db)) {
    const r = await robot.identify(id, true)
    assert.equal(r.status, "done")
    names.push((db.prepare("SELECT path FROM models WHERE id = ?").get(id) as any).path.slice(root.length + 1))
  }
  assert.deepEqual(names.sort(), ["figures/Dune/Gambody/Misc/Worm", "figures/Final Fantasy/3Dmoonn/Uncategorized/Yuna"], "a counter is no franchise: that one waits")
})

test("the files inside name the creator, a bundle names nobody", () => {
  const known = ["Do3D", "Sanix3D", "Gambody", "NomNom Figures", "Wicked", "Abe3D"]
  assert.equal(rules.creatorInside(["red_hood_injustice_2_helmet_by_do3d.stl"], known), "Do3D")
  assert.equal(rules.creatorInside(["a/467_1_3_body.stl", "a/467_1_4_katana.stl", "a/pic.jpg"], known), "Gambody")
  assert.equal(rules.creatorInside(["Nomnom Figures - Jessie/STL/arm.stl", "Nomnom Figures - Jessie/STL/leg.stl"], known), "NomNom Figures")
  assert.equal(rules.creatorInside(["wicked_witch_body.stl", "head.stl"], known), null) // an ordinary word
  assert.equal(rules.creatorInside(["Spawn Sanix3D/a.stl", "Spawn Do3D/b.stl"], known), null)
  assert.equal(rules.creatorInside(["base_1.stl", "10_11_2020.stl"], known), null)
  // One signed figure among others is not the signature of the bundle.
  assert.equal(rules.creatorInside(["Doom Eternal - HQ/a.stl", "Doom Revenant/12_1_1_head.stl", "Doom Revenant/12_2_2_arm.stl", "Doom Revenant/12_3_3_leg.stl"], known), null)
  assert.equal(rules.creatorInside(["FFF/12_1_1_head.stl", "SLA/12_1_1_head.stl"], known), "Gambody")
})

test("the same photo is recognised resized and cropped, another one is not", async () => {
  const sharp = (await import("sharp")).default
  const { prints, samePhoto } = await import("../robot/pictures")
  const draw = (seed: number) => { let s = seed; const r = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="900" height="1200" fill="#445"/>${Array.from({ length: 25 }, () => `<circle cx="${r() * 900}" cy="${r() * 1200}" r="${40 + r() * 160}" fill="rgb(${r() * 255},${r() * 255},${r() * 255})"/>`).join("")}</svg>`) }
  const a = await sharp(draw(7)).png().toBuffer()
  const small = await sharp(a).resize(300).jpeg({ quality: 60 }).toBuffer()
  const square = await sharp(a).resize(240, 240, { fit: "cover" }).webp({ quality: 60 }).toBuffer()
  assert.ok(samePhoto(await prints(a), await prints(small)))
  assert.ok(samePhoto(await prints(a), await prints(square)))
  for (let i = 8; i < 30; i++) assert.ok(!samePhoto(await prints(a), await prints(await sharp(draw(i)).png().toBuffer())))
  assert.deepEqual(await prints(await sharp({ create: { width: 50, height: 50, channels: 3, background: "#fff" } }).png().toBuffer()), [])
})

test("the same photo is proof, unless two people claim it", () => {
  const l = { name: "Eula", creator: null, license: "Genshin Impact", collection: "Garage Kits", files: [] }
  const c = (creator: string, same: boolean) => ({ source: "web", site: "Cults3D", title: "Eula bikini version", url: `https://x/${creator}`, creator, same })
  assert.equal(rules.certain(l, rules.rank(l, [c("Azerama", true), c("Other", false)]))?.creator, "Azerama")
  assert.equal(rules.certain(l, rules.rank(l, [c("Azerama", true), c("Thief", true)])), null)
  assert.equal(rules.certain(l, rules.rank(l, [c("Azerama", false)])), null)
})
