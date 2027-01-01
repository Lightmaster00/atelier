import { after, test } from "node:test"
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import sharp from "sharp"

const base = mkdtempSync(path.join(tmpdir(), "atelier-covers-"))
process.env.ATELIER_LIBRARY_PATH = path.join(base, "parts")
process.env.ATELIER_APPDATA = path.join(base, "appdata")
process.env.ATELIER_LAYOUT = "category/license/creator/collection/model"
after(() => rmSync(base, { recursive: true, force: true }))
const { scanLibrary } = await import("../robot/inventory")
const { measurePictures } = await import("../robot/thumbs")
const { getDb } = await import("../shared/db")

const dir = (name: string) => path.join(base, "parts/figures/DC Comics/Gambody/Uncategorized", name)
async function model(name: string, pictures: Record<string, [number, number] | "broken">) {
  mkdirSync(dir(name), { recursive: true }); writeFileSync(path.join(dir(name), "part.stl"), "solid a\nendsolid a\n")
  for (const [file, size] of Object.entries(pictures)) {
    mkdirSync(path.dirname(path.join(dir(name), file)), { recursive: true })
    writeFileSync(path.join(dir(name), file), size === "broken" ? "not a picture at all" : await sharp({ create: { width: size[0], height: size[1], channels: 3, background: "#345" } }).jpeg().toBuffer())
  }
}
const cover = (name: string) => (getDb().prepare("SELECT f.rel_path FROM models m JOIN model_files f ON f.model_id = m.id AND f.thumb = m.cover WHERE m.name = ?").get(name) as { rel_path: string } | undefined)?.rel_path

test("the cover is the picture that shows the model, not the first of the folder", async () => {
  await model("Batman", { "01_advert.jpg": [980, 500], "02_assembly_guide.jpg": [800, 1000], "IMG/03.jpg": [800, 1000] })
  await model("Broken", { "a.jpg": "broken", "b.jpg": [980, 500] })
  await model("Tiny", { "a.jpg": [200, 250], "b.jpg": [800, 800] })
  await model("Chosen", { "a.jpg": [800, 1000], "photo-atelier-001.jpg": [980, 500], "photo-atelier-002.jpg": [900, 500] })
  await scanLibrary()
  assert.equal(cover("Batman"), "01_advert.jpg", "before the measure: the first one")
  assert.equal((await measurePictures(5000)).more, false)
  assert.equal(cover("Batman"), path.join("IMG", "03.jpg"))
  assert.equal(cover("Broken"), "b.jpg", "an advert is better than nothing")
  assert.equal(cover("Tiny"), "b.jpg")
  assert.equal(cover("Chosen"), "photo-atelier-002.jpg", "added by hand, the last one first")
  await scanLibrary()
  assert.equal(cover("Batman"), path.join("IMG", "03.jpg"), "a new scan keeps the choice")
  assert.equal((await measurePictures(5000)).done, 0, "measured once")
})
