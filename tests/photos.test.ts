import { after, test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const base = mkdtempSync(path.join(tmpdir(), "atelier-photos-"))
process.env.ATELIER_LIBRARY_PATH = path.join(base, "parts")
process.env.ATELIER_APPDATA = path.join(base, "appdata")
process.env.ATELIER_LAYOUT = "category/license/creator/collection/model"
after(() => rmSync(base, { recursive: true, force: true }))
const { STUDIOS, studioOf, depicts, ensurePhotoJobs } = await import("../shared/photos")
const { lookAgain, nextPhoto } = await import("../robot/photos")
const { scanLibrary } = await import("../robot/inventory")
const { getDb } = await import("../shared/db")

const stlflix = STUDIOS[0]!
const page = (title: string) => `<meta property="og:image" content="https://platform.stlflix.com/img/stlflix-og-image.jpg"><h1 class="a">${title} </h1><img src="https://stlflix.b-cdn.net/bolacha_9e.jpg"><img src="https://stlflix.b-cdn.net/Skull_Candle_1_ea5d.jpg?format=webp&amp;width=320">`

test("the page of a studio counts only when it bears the very name", () => {
  assert.deepEqual(stlflix.pages("Blaze, the Dragon Phone Guardian"), ["blaze-the-dragon-phone-guardian", "blaze-the-dragon-phone-guardian-1"].map((p) => `https://platform.stlflix.com/product/${p}`))
  assert.deepEqual(stlflix.pages("3D-Printed Easter Eggs").map((p) => p.split("/").pop()), ["3d-printed-easter-eggs", "easter-eggs", "3d-printed-easter-eggs-1"])
  assert.ok(stlflix.pages("Gurak's Cooking Set").some((p) => p.endsWith("/gurak-s-cooking-set")))
  assert.equal(stlflix.pages("SnowAlien")[0]!.split("/").pop(), "snow-alien")
  assert.equal(stlflix.read(page("Skull Candle"), "Skull Candle"), "https://stlflix.b-cdn.net/Skull_Candle_1_ea5d.jpg?format=webp&width=1400")
  assert.ok(stlflix.read(page("Buccollapsible #2: Hawkeye Jack"), "Buccollapsible 2 Hawkeye Jack"))
  assert.equal(stlflix.read(page("Page not found"), "Skull Candle"), null)
  assert.equal(stlflix.read(page("Skull Bowl"), "Skull Candle"), null)
  assert.equal(studioOf("STLFLIX"), stlflix)
  assert.equal(studioOf("Loot Studios"), null)
})

test("a picture from the search must name the studio and every word of the model", () => {
  const c = (title: string, url = "https://example.com/a", image = "https://example.com/a.jpg") => ({ source: "web", site: "example.com", title, url, image })
  const says = (name: string, title: string, ...more: string[]) => depicts(c(title, ...(more as [])), name, "Loot Studios")
  assert.ok(says("Drow Arachnomancer", "Drow Arachnomancer - Loot Studios 32mm miniature"))
  assert.ok(says("Goblin King", "Painted mini, Loot Studios", "https://blog.lootstudios.com/goblin-king"))
  assert.ok(!says("Drow Arachnomancer", "Drow Priestess - Loot Studios"))
  assert.ok(!says("Drow Arachnomancer", "Drow Arachnomancer by another studio"))
  assert.ok(!says("Crossbowman", "Toll Collectors bundle with Crossbowman, Loot Studios"))
  assert.ok(!says("King", "3D Printable Viking King by Loot Studios"))
  assert.ok(!says("Dog", "Skeleton Dog - Loot Studios"))
  assert.ok(!says("Robot", "Loot Studios Mecha Robot Table Lamp"))
  assert.ok(says("King", "3D Printable King by Loot Studios"))
  assert.ok(says("Goblin King", "Loot Studios | Dungeon Heist: Goblin King (32mm)"))
  assert.ok(!depicts({ ...c("Great White Shark"), description: "designed by Loot Studios" }, "Great White Shark", "Loot Studios"), "the studio is named by the title or the address")
  assert.ok(!says("Clingy Mummy 2", "Clingy Mummy - Loot Studios"))
  assert.ok(!says("Clingy Mummy", "Clingy Mummy 2 - Loot Studios"))
  assert.ok(says("Gurak's Cooking Set", "Gurak's Cooking Set - Loot Studios"))
  assert.ok(!says("STL", "STL Loot Studios"))
})

test("models that only lack a photo, studios with their own pages first, one try each", async () => {
  const put = (rel: string, file = "part.stl") => { const d = path.join(base, "parts", rel); mkdirSync(d, { recursive: true }); writeFileSync(path.join(d, file), "solid a\nendsolid a\n") }
  put("figures/Original/Loot Studios/Uncategorized/Grick"); put("home/Original/Stlflix/Uncategorized/Skull Candle")
  put("home/Original/Unknown Creator/Uncategorized/Nobody"); put("home/Original/Stlflix/Uncategorized/Seen"); put("home/Original/Stlflix/Uncategorized/Seen", "photo.jpg")
  await scanLibrary()
  const db = getDb(), none = new Set<number>()
  const first = nextPhoto(db, true, none)!
  assert.equal(first.name, "Skull Candle")
  assert.equal(nextPhoto(db, true, new Set([first.id]))!.name, "Grick")
  assert.equal(nextPhoto(db, false, new Set([first.id])), null, "without a search engine, only the studios")
  ensurePhotoJobs(db)
  db.prepare("INSERT INTO photo_jobs (model_id, status) SELECT id, 'refused' FROM models WHERE name = 'Skull Candle'").run()
  db.prepare("INSERT INTO photo_jobs (model_id, status) SELECT id, 'none' FROM models WHERE name = 'Grick'").run()
  assert.equal(nextPhoto(db, true, none), null)
})

test("what a search found by the old rule is looked for again, once", async () => {
  const db = getDb(), at = (n: string) => path.join(base, "parts/home/Original/Stlflix/Uncategorized", n)
  for (const [n, site] of [["Small", "cults3d.com"], ["Good", "stlflix.com"]] as const) {
    mkdirSync(at(n), { recursive: true }); writeFileSync(path.join(at(n), "part.stl"), "solid a\nendsolid a\n"); writeFileSync(path.join(at(n), "cover_web.jpg"), "x")
  }
  await scanLibrary()
  for (const [n, site] of [["Small", "cults3d.com"], ["Good", "stlflix.com"]]) db.prepare("INSERT INTO photo_jobs (model_id, status, site, file) SELECT id, 'found', ?, 'cover_web.jpg' FROM models WHERE name = ?").run(site, n)
  lookAgain(db)
  assert.equal(existsSync(path.join(at("Small"), "cover_web.jpg")), false)
  assert.equal(existsSync(path.join(at("Good"), "cover_web.jpg")), true)
  assert.equal(nextPhoto(db, true, new Set())!.name, "Small")
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM photo_jobs WHERE status = 'refused'").get() as { n: number }).n, 1, "a refusal stays")
})
