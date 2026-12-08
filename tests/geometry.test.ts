import { test } from "node:test"
import assert from "node:assert/strict"
import AdmZip from "adm-zip"
import { parseStl, parseObj, parse3mf, parseMesh, fitInPrinter, bboxDims } from "../shared/geometry"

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

/** Cube OBJ de w×h×d mm : 8 sommets, 6 faces quadrilatérales (éventail → 12 triangles). */
function objCube(w: number, h: number, d: number): string {
  const v = [
    [0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0],
    [0, 0, d], [w, 0, d], [w, h, d], [0, h, d],
  ]
  // Quads orientés vers l'extérieur (mêmes faces que le cube binaire, en quads).
  const quads = [
    [0, 1, 2, 3], [4, 7, 6, 5],
    [0, 4, 5, 1], [1, 5, 6, 2],
    [2, 6, 7, 3], [3, 7, 4, 0],
  ]
  let s = "# cube\n"
  for (const p of v) s += `v ${p[0]} ${p[1]} ${p[2]}\n`
  // OBJ : indices 1-based ; tokens « v//n » pour tester le parse d'indices.
  for (const q of quads) s += `f ${q.map((i) => `${i + 1}//1`).join(" ")}\n`
  return s
}

test("parseObj : cube 20×30×40 — boîte, triangles et volume", () => {
  const info = parseObj(Buffer.from(objCube(20, 30, 40)))!
  assert.ok(info)
  assert.deepEqual(info.bbox.min, [0, 0, 0])
  assert.deepEqual(info.bbox.max, [20, 30, 40])
  // 6 quads triangulés en éventail → 12 triangles.
  assert.equal(info.triangles, 12)
  assert.ok(Math.abs(info.volumeMm3 - 20 * 30 * 40) < 0.01, `volume ${info.volumeMm3} ≈ 24000`)
})

test("parseObj : faces v/v/t et fichier sans face → null", () => {
  const info = parseObj(Buffer.from("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1/1/1 2/2/2 3/3/3\n"))!
  assert.ok(info)
  assert.equal(info.triangles, 1)
  assert.equal(parseObj(Buffer.from("v 0 0 0\nv 1 1 1\n")), null)
})

/** Cube 3MF minimal : zip avec 3D/3dmodel.model (unités données en paramètre). */
function threeMfCube(w: number, h: number, d: number, unit = "millimeter"): Buffer {
  const v = [
    [0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0],
    [0, 0, d], [w, 0, d], [w, h, d], [0, h, d],
  ]
  const faces = [
    [1, 2, 3], [1, 3, 4], [5, 7, 6], [5, 8, 7],
    [1, 5, 6], [1, 6, 2], [2, 6, 7], [2, 7, 3],
    [3, 7, 8], [3, 8, 4], [4, 8, 5], [4, 5, 1],
  ]
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="${unit}" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n`
  xml += " <resources><object id=\"1\" type=\"model\"><mesh>\n"
  // Attributs dans un ordre non standard pour tester le parse par attribut.
  for (const p of v) xml += `  <vertex z="${p[2]}" x="${p[0]}" y="${p[1]}"/>\n`
  for (const f of faces) xml += `  <triangle v3="${f[2]}" v1="${f[0]}" v2="${f[1]}"/>\n`
  xml += " </mesh></object></resources>\n <build><item objectid=\"1\"/></build>\n</model>"
  const zip = new AdmZip()
  zip.addFile("3D/3dmodel.model", Buffer.from(xml, "utf8"))
  return zip.toBuffer()
}

test("parse3mf : cube millimètres 10×20×30 — boîte et volume", () => {
  const info = parse3mf(threeMfCube(10, 20, 30))!
  assert.ok(info)
  assert.deepEqual(info.bbox.min, [0, 0, 0])
  assert.deepEqual(info.bbox.max, [10, 20, 30])
  assert.equal(info.triangles, 12)
  assert.ok(Math.abs(info.volumeMm3 - 6000) < 0.01, `volume ${info.volumeMm3} ≈ 6000`)
})

test("parse3mf : unités pouces converties en mm", () => {
  const info = parse3mf(threeMfCube(1, 1, 1, "inch"))!
  assert.ok(info)
  assert.deepEqual(info.bbox.max, [25.4, 25.4, 25.4])
})

test("parse3mf : zip sans modèle ou illisible → null", () => {
  const zip = new AdmZip()
  zip.addFile("readme.txt", Buffer.from("rien"))
  assert.equal(parse3mf(zip.toBuffer()), null)
  assert.equal(parse3mf(Buffer.from("pas un zip")), null)
})

test("parseMesh : aiguille selon l'extension", () => {
  assert.ok(parseMesh(".STL", Buffer.from(asciiCube(5, 5, 5))))
  assert.ok(parseMesh(".obj", Buffer.from(objCube(5, 5, 5))))
  assert.ok(parseMesh(".3mf", threeMfCube(5, 5, 5)))
  assert.equal(parseMesh(".ply", Buffer.from("x")), null)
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