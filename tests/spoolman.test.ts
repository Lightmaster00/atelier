import { test } from "node:test"
import assert from "node:assert/strict"
import { parseSpoolmanCsv, parseSpoolmanJson, parseSpoolmanFile } from "../shared/spoolman"

test("parseSpoolmanCsv : en-têtes français, séparateur ;", () => {
  const csv = "fabricant;matiere;couleur;restant;prix;emplacement\nPolymaker;PLA;Bleu;850;22.5;etagere1"
  const rows = parseSpoolmanCsv(csv)
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0], {
    spoolmanId: undefined,
    material: "PLA",
    colorName: "Bleu",
    manufacturer: "Polymaker",
    remaining: 850,
    pricePaid: 22.5,
    location: "etagere1",
  })
})

test("parseSpoolmanCsv : en-têtes anglais, séparateur ,", () => {
  const csv = "brand,material,color,remaining\nElegoo,PETG,Black,900"
  const rows = parseSpoolmanCsv(csv)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].manufacturer, "Elegoo")
  assert.equal(rows[0].material, "PETG")
  assert.equal(rows[0].remaining, 900)
})

test("parseSpoolmanCsv : virgule décimale", () => {
  const csv = "matiere;restant\nPLA;850,5"
  const rows = parseSpoolmanCsv(csv)
  assert.equal(rows[0].remaining, 850.5)
})

test("parseSpoolmanCsv : en-têtes insuffisants → vide", () => {
  assert.deepEqual(parseSpoolmanCsv("a;b\nc;d"), [])
  assert.deepEqual(parseSpoolmanCsv(""), [])
})

test("parseSpoolmanJson : format Spoolman imbriqué", () => {
  const json = JSON.stringify([
    { id: 42, filament: { name: "PETG", color: "Noir", external_spool: { name: "Elegoo" } }, remaining_weight: 900, location: "box" },
  ])
  const rows = parseSpoolmanJson(json)
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0], {
    spoolmanId: "42",
    material: "PETG",
    colorName: "Noir",
    manufacturer: "Elegoo",
    remaining: 900,
    pricePaid: undefined,
    location: "box",
  })
})

test("parseSpoolmanJson : format plat + {spools:[…]}", () => {
  const rows = parseSpoolmanJson(JSON.stringify({ spools: [{ material: "ABS", remaining: 500 }] }))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].material, "ABS")
})

test("parseSpoolmanJson : bobine sans restant ignorée", () => {
  const rows = parseSpoolmanJson(JSON.stringify([{ id: 1, filament: { name: "PLA" } }]))
  assert.equal(rows.length, 0)
})

test("parseSpoolmanFile : détection du format", () => {
  // JSON détecté par le contenu
  const json = parseSpoolmanFile('[{"material":"PLA","remaining":10}]')
  assert.equal(json[0].material, "PLA")
  // CSV détecté par le nom de fichier
  const csv = parseSpoolmanFile("matiere;restant\nPLA;10", "export.csv")
  assert.equal(csv[0].remaining, 10)
})