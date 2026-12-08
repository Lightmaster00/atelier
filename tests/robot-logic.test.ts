import { test } from "node:test"
import assert from "node:assert/strict"
import { classifyType } from "../robot/types"
import { extractFromFolderName, parseInfoNfo } from "../robot/licenses"
import { recognizeVariant, extractScale, ROOT_VARIANT } from "../robot/variants"
import { detectCompleteness, countReferenceParts } from "../robot/completeness"

// --- Types -------------------------------------------------------------------

test("classifyType : la catégorie l'emporte", () => {
  assert.equal(classifyType("Déco", "Vase spiralé"), "Déco")
  assert.equal(classifyType("Figurine", "quelque chose"), "Figurine")
})

test("classifyType : mots-clés du nom", () => {
  assert.equal(classifyType("Autre", "Buste de dragon"), "Buste")
  assert.equal(classifyType("Autre", "Chibi Nami"), "Chibi")
  assert.equal(classifyType("Autre", "Diorama combat"), "Diorama")
  assert.equal(classifyType("Autre", "Crochet mural fonctionnel"), "Pièce fonctionnelle")
})

test("classifyType : défaut Figurine", () => {
  assert.equal(classifyType("Divers", "Random object"), "Figurine")
})

// --- Licences ---------------------------------------------------------------

test("extractFromFolderName : « Nami (One Piece) »", () => {
  const r = extractFromFolderName("Nami (One Piece)")
  assert.equal(r.character, "Nami")
  assert.equal(r.license, "One Piece")
})

test("extractFromFolderName : sans parenthèses → vide", () => {
  const r = extractFromFolderName("Simple support")
  assert.equal(r.license, undefined)
  assert.equal(r.character, undefined)
})

test("parseInfoNfo : Series et Character", () => {
  const r = parseInfoNfo("<Info><Series>Pokémon</Series><Character>Pikachu</Character></Info>")
  assert.equal(r.series, "Pokémon")
  assert.equal(r.character, "Pikachu")
})

test("countReferenceParts : liste de pièces", () => {
  assert.equal(countReferenceParts("<Info><Part>body</Part><Part>head</Part></Info>"), 2)
  assert.equal(countReferenceParts("<Info><Series>X</Series></Info>"), undefined)
})

// --- Variantes ---------------------------------------------------------------

test("recognizeVariant : noms connus", () => {
  assert.deepEqual(recognizeVariant("Supported"), { kind: "support" })
  assert.deepEqual(recognizeVariant("Presupported"), { kind: "support" })
  assert.deepEqual(recognizeVariant("SFW"), { kind: "contenu" })
  assert.deepEqual(recognizeVariant("NSFW"), { kind: "contenu" })
  assert.deepEqual(recognizeVariant("1-12 Scale"), { kind: "echelle" })
  assert.deepEqual(recognizeVariant("1/6"), { kind: "echelle" })
})

test("extractScale : échelles", () => {
  assert.equal(extractScale("1-12 Scale"), "1/12")
  assert.equal(extractScale("1/24 scale"), "1/24")
  assert.equal(extractScale("Supported"), null)
})

test("ROOT_VARIANT", () => {
  assert.equal(ROOT_VARIANT, "Racine")
})

// --- Complétude ---------------------------------------------------------------

const mesh = (name: string) => ({ rel: name, ext: ".stl" })

test("detectCompleteness : référence Info.nfo", () => {
  const files = [mesh("a.stl"), mesh("b.stl"), mesh("c.stl")]
  assert.equal(detectCompleteness({ files, referenceParts: 3 }), "complet")
  assert.equal(detectCompleteness({ files, referenceParts: 5 }), "incomplet 3/5")
})

test("detectCompleteness : série numérotée avec trou", () => {
  const files = [mesh("part_1.stl"), mesh("part_2.stl"), mesh("part_4.stl")]
  assert.equal(detectCompleteness({ files }), "probablement incomplet")
})

test("detectCompleteness : série numérotée complète", () => {
  const files = [mesh("part_1.stl"), mesh("part_2.stl"), mesh("part_3.stl")]
  assert.equal(detectCompleteness({ files }), "non vérifié")
})

test("detectCompleteness : paire gauche/droite bancale", () => {
  const files = [mesh("arm_left.stl"), mesh("arm_right.stl"), mesh("leg_left.stl")]
  assert.equal(detectCompleteness({ files }), "probablement incomplet")
})

test("detectCompleteness : paires équilibrées", () => {
  const files = [mesh("arm_left.stl"), mesh("arm_right.stl")]
  assert.equal(detectCompleteness({ files }), "non vérifié")
})

test("detectCompleteness : archive à extraire / vide", () => {
  assert.equal(detectCompleteness({ files: [{ rel: "pack.zip", ext: ".zip" }] }), "archive")
  assert.equal(detectCompleteness({ files: [] }), "vide")
  assert.equal(detectCompleteness({ files: [{ rel: "render.png", ext: ".png" }] }), "vide")
})