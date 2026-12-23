import { test } from "node:test"
import assert from "node:assert/strict"
import AdmZip from "adm-zip"
import { parse3mf, parseObj, parseStl } from "../shared/geometry"

// 10 mm cube, outward faces.
const V = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]]
const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]

function check(info: ReturnType<typeof parseStl>, volume: number, size: number[]) {
  assert.ok(info)
  assert.ok(Math.abs(info.volumeMm3 - volume) < 0.01, `volume ${info.volumeMm3}, expected ${volume}`)
  assert.deepEqual(info.bbox.max.map((v, i) => Math.round((v - info.bbox.min[i]!) * 1000) / 1000), size)
}

function binary(header: string, trailing = 0) {
  const b = Buffer.alloc(84 + F.length * 50 + trailing)
  b.write(header)
  b.writeUInt32LE(F.length, 80)
  F.forEach((f, i) => f.forEach((v, j) => V[v]!.forEach((c, k) => b.writeFloatLE(c, 84 + i * 50 + 12 + j * 12 + k * 4))))
  return b
}

test("binary STL, whatever its header says", () => {
  for (const header of ["Exported", "solid piece", "solid facet normal vertex"]) check(parseStl(binary(header)), 1000, [10, 10, 10])
  check(parseStl(binary("solid piece", 7)), 1000, [10, 10, 10])
})

test("text STL has a volume; a damaged file is refused", () => {
  const text = "solid a\n" + F.map((f) => `facet normal 0 0 0\nouter loop\n${f.map((v) => `vertex ${V[v]!.join(" ")}`).join("\n")}\nendloop\nendfacet`).join("\r\n") + "\nendsolid"
  check(parseStl(Buffer.from(text)), 1000, [10, 10, 10])
  assert.equal(parseStl(binary("Exported").subarray(0, 300)), null)
  assert.equal(parseStl(Buffer.alloc(0)), null)
})

test("OBJ with negative indices", () => {
  check(parseObj(Buffer.from(V.map((v) => `v ${v.join(" ")}`).join("\n") + "\n" + F.map((f) => `f ${f.map((i) => i - 8).join(" ")}`).join("\n"))), 1000, [10, 10, 10])
})

const mesh = `<mesh><vertices>${V.map((v) => `<vertex x="${v[0]}" y="${v[1]}" z="${v[2]}"/>`).join("")}</vertices><triangles>${F.map((f) => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`).join("")}</triangles></mesh>`
const model = (resources: string, build: string, unit = "millimeter") => `<model unit="${unit}"><resources>${resources}</resources><build>${build}</build></model>`
function zip(files: Record<string, string>) {
  const z = new AdmZip()
  for (const [name, text] of Object.entries(files)) z.addFile(name, Buffer.from(text))
  return z.toBuffer()
}
const one = (resources: string, build: string, unit?: string) => zip({ "3D/3dmodel.model": model(resources, build, unit) })

test("3MF: exact volume, unit, scale, copies, mirror", () => {
  const cube = `<object id="1" type="model">${mesh}</object>`
  check(parse3mf(one(cube, '<item objectid="1"/>')), 1000, [10, 10, 10])
  check(parse3mf(one(cube, "")), 1000, [10, 10, 10])
  check(parse3mf(one(cube, '<item objectid="1"/>', "centimeter")), 1_000_000, [100, 100, 100])
  check(parse3mf(one(cube, '<item objectid="1" transform="2 0 0 0 2 0 0 0 2 5 5 0"/>')), 8000, [20, 20, 20])
  check(parse3mf(one(cube, '<item objectid="1"/><item objectid="1" transform="-1 0 0 0 1 0 0 0 1 40 0 0"/>')), 2000, [40, 10, 10])
})

test("3MF: sub-objects in another file, supports left out", () => {
  const main = model('<object id="2"><components><component p:path="/3D/Objects/a.model" objectid="7" transform="1 0 0 0 1 0 0 0 1 0 0 10"/></components></object>' +
    `<object id="3" type="support">${mesh}</object>`, '<item objectid="2" transform="2 0 0 0 2 0 0 0 2 0 0 0"/><item objectid="3"/>')
  const info = parse3mf(zip({ "3D/3dmodel.model": main, "3D/Objects/a.model": model(`<object id="7">${mesh}</object>`, "") }))
  check(info, 8000, [20, 20, 20])
  assert.equal(info!.bbox.min[2], 20)
})
