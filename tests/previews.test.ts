import { after, test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const base = mkdtempSync(path.join(tmpdir(), "atelier-previews-"))
const root = path.join(base, "parts")
mkdirSync(root)
process.env.ATELIER_LIBRARY_PATH = root
process.env.ATELIER_APPDATA = path.join(base, "appdata")
after(() => rmSync(base, { recursive: true, force: true }))

const { scanLibrary } = await import("../robot/inventory")
const { buildPreview, computeGeometry, previewPath, prunePreviews, triangleBudget } = await import("../robot/previews")
const { parseMesh, readMeshFile } = await import("../shared/geometry")
const { decodePreview, encodePreview } = await import("../shared/preview-format")
const { arrange, defaultGroup, isInPlace, isSupportedFolder } = await import("../shared/assembly")
const { summarize } = await import("../shared/summary")
const { buildFilter } = await import("../shared/library")
const { getDb } = await import("../shared/db")

type V = [number, number, number]
/** Binary STL of a sphere (radii per axis) made of n × 2n quads. */
function sphere(r: V, at: V, n = 40): Buffer {
  const point = (i: number, j: number): V => {
    const a = (Math.PI * i) / n, b = (Math.PI * j) / n
    return [at[0] + r[0] * Math.sin(a) * Math.cos(b), at[1] + r[1] * Math.sin(a) * Math.sin(b), at[2] + r[2] * Math.cos(a)]
  }
  const tris: V[][] = []
  for (let i = 0; i < n; i++) for (let j = 0; j < 2 * n; j++) {
    const [a, b, c, d] = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)]
    if (i < n - 1) tris.push([a!, b!, c!])
    if (i > 0) tris.push([a!, c!, d!])
  }
  const out = Buffer.alloc(84 + tris.length * 50)
  out.write("solid sphere")
  out.writeUInt32LE(tris.length, 80)
  tris.forEach((t, i) => t.forEach((v, j) => v.forEach((x, k) => out.writeFloatLE(x, 84 + i * 50 + 12 + j * 12 + k * 4))))
  return out
}
function put(rel: string, content: Buffer | string) {
  const p = path.join(root, rel)
  mkdirSync(path.dirname(p), { recursive: true })
  writeFileSync(p, content)
}
const box = (min: V, max: V) => ({ min, max })

test("a file read by slices gives the same result as in memory", () => {
  const data = sphere([10, 12, 14], [1, 2, 3])
  put("tmp/a.stl", data)
  assert.deepEqual(readMeshFile(path.join(root, "tmp/a.stl"), ".stl"), parseMesh(".stl", data))
  rmSync(path.join(root, "tmp"), { recursive: true })
})

test("a preview is much lighter and keeps the shape", async () => {
  const data = sphere([20, 20, 30], [100, 0, 0], 160)
  const info = parseMesh(".stl", data)!
  const mesh = (await buildPreview(info.bbox, (tap) => { parseMesh(".stl", data, tap) }, 3000))!
  assert.ok(mesh.indices.length / 3 <= 3300 && mesh.indices.length / 3 > 500, `${mesh.indices.length / 3} triangles`)
  const back = decodePreview(encodePreview(mesh))!
  assert.equal(back.indices.length, mesh.indices.length)
  let volume = 0
  const p = back.positions, q = back.indices
  for (let t = 0; t < q.length; t += 3) {
    const [a, b, c] = [q[t]! * 3, q[t + 1]! * 3, q[t + 2]! * 3]
    volume += (p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)) / 6
  }
  assert.ok(Math.abs(Math.abs(volume) / info.volumeMm3 - 1) < 0.03, `volume ratio ${Math.abs(volume) / info.volumeMm3}`)
  for (let i = 0; i < p.length; i += 3) assert.ok(p[i]! > 79.5 && p[i]! < 120.5)
  assert.equal(decodePreview(new Uint8Array(10)), null)
  assert.equal(decodePreview(encodePreview(mesh).subarray(0, 100)), null)
  assert.ok(triangleBudget(1) > triangleBudget(100))
})

test("assembled or laid out", () => {
  const body = { id: 1, bbox: box([-10, -10, 20], [10, 10, 60]) }, head = { id: 2, bbox: box([-6, -6, 58], [6, 6, 75]) }, legs = { id: 3, bbox: box([-10, -8, 0], [10, 8, 22]) }
  assert.equal(isInPlace([body, head, legs]), true)
  const plate = [0, 1, 2].map((i) => ({ id: i, bbox: box([i * 30, 0, 0], [i * 30 + 20, 20, 20 + i * 9]) }))
  assert.equal(isInPlace(plate), false, "all on the plate")
  const origin = [0, 1, 2].map((i) => ({ id: i, bbox: box([-10 - i, -10, -5 - i * 4], [10 + i, 10, 5 + i * 4]) }))
  assert.equal(isInPlace(origin), false, "all around the origin")
  const scattered = [0, 1, 2].map((i) => ({ id: i, bbox: box([i * 90, i * 90, i * 90], [i * 90 + 9, i * 90 + 9, i * 90 + 9]) }))
  assert.equal(isInPlace(scattered), false, "nothing touches")

  const moved = [body, head, legs].map((p) => { const o = arrange([body, head, legs], false).get(p.id)!; return { min: p.bbox.min.map((v, a) => v + o[a]!), max: p.bbox.max.map((v, a) => v + o[a]!) } })
  for (const [i, a] of moved.entries()) {
    assert.ok(Math.abs(a.min[2]!) < 1e-9)
    for (const b of moved.slice(i + 1)) assert.ok(a.max[0]! <= b.min[0]! || b.max[0]! <= a.min[0]! || a.max[1]! <= b.min[1]! || b.max[1]! <= a.min[1]!, "no overlap")
  }
})

test("parts shown by default: no supported copy, one version, all real sub-folders", () => {
  const f = (variant: string | null, n = 1, hasMesh = true) => Array.from({ length: n }, (_, i) => ({ id: i, variant, hasMesh }))
  assert.equal(isSupportedFolder("Pre-Supported"), true)
  assert.equal(isSupportedFolder("Unsupported"), false)
  assert.equal(defaultGroup([...f("Racine", 3), ...f("Presupported", 3)]).files.length, 3)
  assert.equal(defaultGroup(f("Supported", 4)).files.length, 4)
  assert.equal(defaultGroup([...f("Body", 2), ...f("Arms", 2)]).files.length, 4)
  assert.equal(defaultGroup([...f("1-6 Scale", 5), ...f("1-10 scale", 2)]).variant, "1-6 Scale")
  assert.equal(defaultGroup([...f("Racine", 2), ...f("Racine", 3, false)]).files.length, 2)
})

test("the robot prepares opened models first, draws them, and cleans up", async () => {
  const model = (name: string, parts: Record<string, Buffer>) => { for (const [n, b] of Object.entries(parts)) put(`figures/Me/Set/${name}/${n}.stl`, b); }
  model("A", { body: sphere([10, 10, 20], [0, 0, 20]) })
  model("B", { body: sphere([10, 10, 20], [0, 0, 20]), head: sphere([8, 8, 8], [0, 0, 45]), base: sphere([25, 25, 4], [0, 0, 0]) })
  put("figures/Me/Set/A/broken.stl", "not a mesh")
  await scanLibrary()
  const db = getDb()
  const id = (n: string) => (db.prepare("SELECT id FROM models WHERE name = ?").get(n) as any).id
  db.prepare("INSERT INTO preview_requests VALUES (?)").run(id("B"))
  assert.equal((await computeGeometry(1)).done, 1)
  assert.equal((db.prepare("SELECT model_id FROM model_files WHERE preview IS NOT NULL").get() as any).model_id, id("B"))
  assert.equal((await computeGeometry(30_000)).left, 0)
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM preview_requests").get() as any).n, 0)
  const drawn = (n: string) => (db.prepare("SELECT render FROM models WHERE name = ?").get(n) as any).render as string
  const png = readFileSync(previewPath(drawn("B")))
  assert.equal(png.subarray(1, 4).toString(), "PNG")
  assert.ok(png.length > 2000)
  assert.ok(existsSync(previewPath(drawn("A"))))

  await scanLibrary()
  assert.equal((await computeGeometry(1000)).done, 0, "nothing is read twice")
  assert.equal(prunePreviews(), 0)
  rmSync(path.join(root, "figures/Me/Set/B/head.stl"))
  await scanLibrary()
  assert.equal(drawn("B"), null, "outdated picture dropped")
  await computeGeometry(1000)
  assert.ok(existsSync(previewPath(drawn("B"))))
  assert.equal(prunePreviews(), 2)
  assert.equal(readdirSync(path.join(base, "appdata", "previews")).flatMap((d) => readdirSync(path.join(base, "appdata", "previews", d))).length, 5)
})

test("summary: size, material, cost and printers", () => {
  const db = getDb()
  db.prepare("INSERT INTO printers (name, technology, volume_x, volume_y, volume_z) VALUES ('Small', 'resine', 30, 30, 30), ('Big', 'fdm', 200, 200, 200)").run()
  const p = db.prepare("INSERT INTO products (technology, material, price_ref, net_volume_ml) VALUES ('resine', 'Std', 30, 1000)").run()
  db.prepare("INSERT INTO stock_items (product_id, remaining) VALUES (?, 5)").run(p.lastInsertRowid)
  const s = summarize(db, (db.prepare("SELECT id FROM models WHERE name = 'B'").get() as any).id)
  assert.deepEqual([s.parts, s.measured, s.in_place], [2, 2, true])
  assert.ok(Math.abs(s.dims![2] - 44) < 0.3)
  const small = s.printers.find((x) => x.name === "Small")!, big = s.printers.find((x) => x.name === "Big")!
  assert.equal(small.fits, false)
  assert.equal(small.enough, false)
  assert.ok(Math.abs(small.cost! - small.amount * 0.03) < 0.01)
  assert.deepEqual([big.fits, big.cost, big.enough], [true, null, null])
})

test("random order: stable for a seed, no repeat between pages", () => {
  const db = getDb()
  const add = db.prepare("INSERT INTO models (path, name) VALUES (?, ?)")
  for (let i = 0; i < 120; i++) add.run(`/r/${i}`, `R${i}`)
  const page = (seed: string, offset: number) => {
    const { where, params, order } = buildFilter({ sort: "random", seed })
    return (db.prepare(`SELECT m.id FROM models m WHERE ${where} ORDER BY ${order} LIMIT 40 OFFSET ?`).all(...params, offset) as any[]).map((r) => r.id)
  }
  const all = [0, 40, 80, 120].flatMap((o) => page("5", o))
  assert.equal(new Set(all).size, 122)
  assert.notDeepEqual(page("5", 0), page("6", 0))
  assert.doesNotThrow(() => page("x'; DROP", 0))
})
