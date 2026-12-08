import { test } from "node:test"
import assert from "node:assert/strict"
import { parseStl, fitInPrinter, bboxDims } from "../shared/geometry"

/** Cube ASCII de w×h×d mm, 12 triangles. */
function asciiCube(w: number, h: number, d: number): string {
  const v = [
    [0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0],
    [0, 0, d], [w, 0, d], [w, h, d], [0, h, d],
  ]
  const faces = [
    [0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6],
    [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2],
    [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0],
  ]
  let s = "solid cube\n"
  for (const t of faces) {
    s += " facet normal 0 0 0\n  outer loop\n"
    for (const i of t) s += `  vertex ${v[i][0]} ${v[i][1]} ${v[i][2]}\n`
    s += " endloop\nendfacet\n"
  }
  return s + "endsolid cube\n"
}

/** Cube STL binaire de w×h×d mm (12 triangles, en-tête vide). */
function binaryCube(w: number, h: number, d: number): Buffer {
  const v = [
    [0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0],
    [0, 0, d], [w, 0, d], [w, h, d], [0, h, d],
  ]
  // Faces orientées vers l'extérieur (sens trigonométrique vu de dehors) :
  // le volume signé vaut alors ±V exactement.
  const faces = [
    [0, 3, 2], [0, 2, 1], // bas  (-z)
    [4, 5, 6], [4, 6, 7], // haut (+z)
    [0, 1, 5], [0, 5, 4], // avant (-y)
    [1, 2, 6], [1, 6, 5], // droite (+x)
    [2, 3, 7], [2, 7, 6], // arrière (+y)
    [3, 0, 4], [3, 4, 7], // gauche (-x)
  ]
  const buf = Buffer.alloc(84 + faces.length * 50)
  buf.writeUInt32LE(faces.length, 80)
  faces.forEach((t, i) => {
    // Bloc de 50 o : normale (12 o, laissée à zéro), 3 sommets (36 o), attribut (2 o).
    let o = 84 + i * 50 + 12
    for (const vi of t) {
      buf.writeFloatLE(v[vi][0], o)
      buf.writeFloatLE(v[vi][1], o + 4)
      buf.writeFloatLE(v[vi][2], o + 8)
      o += 12
    }
  })
  return buf
}

test("parseStl : cube ASCII 20×30×40", () => {
  const info = parseStl(Buffer.from(asciiCube(20, 30, 40)))!
  assert.ok(info)
  assert.deepEqual(info.bbox.min, [0, 0, 0])
  assert.deepEqual(info.bbox.max, [20, 30, 40])
  assert.equal(info.triangles, 12)
})

test("parseStl : cube binaire 10 mm — boîte englobante et volume", () => {
  const info = parseStl(binaryCube(10, 10, 10))!
  assert.ok(info)
  assert.deepEqual(info.bbox.max, [10, 10, 10])
  assert.equal(info.triangles, 12)
  // Volume signé d'un cube fermé : ±1000 mm³ (float32 → tolérance ; le signe
  // dépend du sens des faces).
  assert.ok(Math.abs(Math.abs(info.volumeMm3) - 1000) < 0.01, `volume ${info.volumeMm3} ≈ 1000`)
})

test("parseStl : fichier illisible → null", () => {
  assert.equal(parseStl(Buffer.from("pas un stl")), null)
  assert.equal(parseStl(Buffer.alloc(10)), null)
})

test("fitInPrinter : pièce qui rentre droit", () => {
  const r = fitInPrinter({ min: [0, 0, 0], max: [100, 100, 100] }, 200, 200, 200)
  assert.equal(r.fits, true)
  assert.equal(r.maxScale, 2)
})

test("fitInPrinter : pièce trop grande", () => {
  const r = fitInPrinter({ min: [0, 0, 0], max: [300, 300, 300] }, 200, 200, 200)
  assert.equal(r.fits, false)
  assert.equal(r.fitsRotated, false)
  assert.ok(r.maxScale < 1)
})

test("fitInPrinter : pièce qui ne rentre qu'en tournant", () => {
  // 240×40×30 dans une machine 220×125×250 : seul l'axe long en Z passe.
  const r = fitInPrinter({ min: [0, 0, 0], max: [240, 40, 30] }, 220, 125, 250)
  assert.equal(r.fits, false)
  assert.equal(r.fitsRotated, true)
  assert.ok(r.maxScale >= 1)
})

test("bboxDims : arrondi au dixième", () => {
  const dims = bboxDims({ min: [0.04, 1, 2], max: [20.043, 31, 42] })
  assert.deepEqual(dims, [20, 30, 40])
})