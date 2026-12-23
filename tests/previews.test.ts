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
const { arrange, defaultGroup, detectUp, isInPlace, stand, standBox, UPS, isSupportedFolder } = await import("../shared/assembly")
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

test("real-life sets: repeats, projects, alternatives and one-piece versions are left out", () => {
  let id = 0
  const f = (rel_path: string, min: V, max: V, volume_mm3: number) => ({ id: id++, variant: rel_path.includes("/") ? rel_path.split("/")[0]! : null, hasMesh: true, rel_path, bbox: box(min, max), volume_mm3 })
  const names = (files: any[]) => defaultGroup(files).left.map((l) => `${l.file.rel_path} ${l.why}`).sort()
  // The same dog in two folders, plus two slicer projects.
  assert.deepEqual(names([
    f("Mono/body.stl", [0, 0, 0], [55, 91, 77], 88_846), f("Mono/head.stl", [90, 80, 0], [137, 132, 27], 20_272),
    f("Multi/body.stl", [0, 0, 0], [55, 91, 77], 88_846), f("Multi/head.3mf", [92, 89, 0], [139, 141, 27], 20_272),
    f("one.3mf", [50, 59, 0], [191, 175, 77], 109_118), f("two.3mf", [43, -253, 0], [462, 173, 77], 218_236),
  ]), ["Multi/body.stl same", "Multi/head.3mf same", "one.3mf project", "two.3mf project"])
  // Mirrored arms are two parts, not a repeat.
  assert.deepEqual(names([f("Left/arm.stl", [0, 0, 0], [5, 5, 20], 300), f("Right/arm.stl", [50, 0, 0], [55, 5, 20], 300)]), [])
  // Assembled figure: second base, bare or helmeted head, one-piece copy set aside.
  const figure = [
    f("base.stl", [-30, -30, 0], [30, 30, 8], 9000), f("base_v2.stl", [-30, -30, 0], [30, 30, 8], 7000), f("body.stl", [-10, -10, 7], [10, 10, 50], 8000),
    f("arm_l.stl", [-18, -5, 25], [-8, 5, 45], 900), f("arm_r.stl", [8, -5, 25], [18, 5, 45], 900), f("headnohelmet.stl", [-6, -6, 48], [6, 6, 62], 700), f("helmet.stl", [-7, -7, 48], [7, 7, 63], 800),
    f("body_with_arms.stl", [150, -10, 7], [186, 10, 50], 9800),
  ]
  assert.deepEqual(names(figure), ["base.stl alternative", "body_with_arms.stl apart", "helmet.stl alternative"])
  assert.equal(defaultGroup(figure).files.length, 5)
  // A lone part that repeats nothing is never left out: it has to be printed.
  assert.deepEqual(names([...figure.slice(0, 7), f("leg_rear_l.stl", [100, 90, 40], [120, 110, 60], 2900)]), ["base.stl alternative", "helmet.stl alternative"])
  // A plain mesh is kept rather than the project holding it.
  assert.deepEqual(names([f("tree.stl", [0, 0, 0], [80, 80, 190], 318_000), f("star.stl", [90, 0, 0], [100, 30, 10], 1240), f("tree_color.3mf", [0, 0, 0], [80, 80, 193], 317_900)]), ["tree_color.3mf project"])
  // Parts not measured yet: nothing is guessed.
  assert.equal(defaultGroup(figure.map((x, i) => (i ? x : { ...x, bbox: null }))).files.length, 8)
})

test("a figure sharing a side by chance is still assembled; parts lined up along Y are not", () => {
  const p = (id: number, min: V, max: V) => ({ id, bbox: box(min, max) })
  assert.equal(isInPlace([p(1, [-35, -21, 60], [32, 28, 150]), p(2, [-34, -21, 70], [-7, 20, 91]), p(3, [-50, -21, 80], [-8, 2, 149]), p(4, [-51, -21, 0], [31, 39, 80])]), true)
  assert.equal(isInPlace([p(1, [0, 0, 0], [20, 40, 20]), p(2, [30, 0, -5], [50, 20, 9]), p(3, [60, 0, -9], [80, 30, 20])]), false)
  // Two bodies left where they were sculpted, four legs on the plate.
  assert.equal(isInPlace([p(1, [-30, -21, -59], [21, 77, -12]), p(2, [-60, -88, -55], [62, 32, 87]), p(3, [0, 70, 0], [64, 107, 20]), p(4, [0, 30, 0], [63, 66, 20]), p(5, [5, 150, 0], [62, 187, 10]), p(6, [5, 110, 0], [62, 147, 10])]), false)
})

test("models exported with Y up are stood upright", async () => {
  const lying = async (offset: V) => { // a figure on a flat base, Y up
    const figure = sphere([8, 30, 8], [0, 35, 0]), base = Buffer.alloc(84 + 12 * 50)
    base.writeUInt32LE(12, 80)
    const c = [[-20, 0, -20], [20, 0, -20], [20, 8, -20], [-20, 8, -20], [-20, 0, 20], [20, 0, 20], [20, 8, 20], [-20, 8, 20]]
    ;[[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
      .forEach((t, i) => t.forEach((v, j) => c[v]!.forEach((x, k) => base.writeFloatLE(x + offset[k]!, 84 + i * 50 + 12 + j * 12 + k * 4))))
    return Promise.all([figure, base].map(async (data) => { const info = parseMesh(".stl", data)!; return { bbox: info.bbox, mesh: (await buildPreview(info.bbox, (tap) => { parseMesh(".stl", data, tap) }, 3000))! } }))
  }
  const parts = await lying([0, 0, 0])
  assert.equal(detectUp(parts, true), "y")
  const upright = parts.map(({ bbox, mesh }) => { const at = mesh.positions.slice(); for (let i = 0; i < at.length; i += 3) at.set(stand("y", at[i]!, at[i + 1]!, at[i + 2]!), i); return { bbox: standBox("y", bbox), mesh: { ...mesh, positions: at } } })
  assert.equal(detectUp(upright, true), "z", "already upright: left alone")
  assert.ok(Math.abs(upright[0]!.bbox.max[2] - 65) < 0.01)
  for (const up of UPS) { // rotations keep handedness
    const [x, y, z] = [stand(up, 1, 0, 0), stand(up, 0, 1, 0), stand(up, 0, 0, 1)]
    const det = x[0] * (y[1] * z[2] - y[2] * z[1]) - y[0] * (x[1] * z[2] - x[2] * z[1]) + z[0] * (x[1] * y[2] - x[2] * y[1])
    assert.equal(det, 1, up)
  }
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

test("a hand-made orientation is kept through scans", async () => {
  const { cleanPatch, editModel } = await import("../server/utils/edit")
  const db = getDb()
  const m = db.prepare("SELECT id, path FROM models WHERE name = 'B'").get() as { id: number; path: string }
  assert.equal(cleanPatch({ up: "sideways" }).empty, true)
  editModel(db, m, cleanPatch({ up: "x" }))
  assert.ok(Math.abs(summarize(db, m.id).dims![2] - 50) < 0.3)
  await computeGeometry(1000)
  const render = () => (db.prepare("SELECT render FROM models WHERE id = ?").get(m.id) as any).render
  const before = render()
  assert.ok(before)
  await scanLibrary()
  assert.equal(render(), before, "not drawn again for nothing")
  assert.ok(Math.abs(summarize(db, m.id).dims![2] - 50) < 0.3)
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
