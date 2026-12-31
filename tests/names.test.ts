import { test } from "node:test"
import assert from "node:assert/strict"
import { cleanName, collectionLabel, licenseSpellings, universeOf } from "../shared/names"
import { isHousehold, saysNothing } from "../shared/guess"

test("names people can read", () => {
  // Real folder names: [folder, license, creator, collection, expected]
  const cases: Array<[string, string, string, string, string]> = [
    ["Ebon Hawk - Gambody", "Star Wars", "Gambody", "", "Ebon Hawk"],
    ["Groot Adult- Gambody", "Marvel", "Gambody", "", "Groot Adult"],
    ["Leonidas 300 - Sanix", "300", "Sanix3D", "", "Leonidas 300"],
    ["3DMomoji - Naruto-Kushina SFW&NSFW", "Naruto", "3DMomoji", "", "Kushina"],
    ["3DMomoji - Yu Yu Hakusho-Yusuke Urameshi [SFW]", "Yu Yu Hakusho", "3DMomoji", "", "Yusuke Urameshi"],
    ["Starfire (DC)", "DC Comics", "3Dmoonn", "", "Starfire"],
    ["Mel Medarda (Arcane)", "League of Legends", "CW Studio", "", "Mel Medarda"],
    ["Astarion (Baldurs Gate 3)", "Baldur's Gate 3", "Bulkamancer", "", "Astarion"],
    ["Monoco & Noco - Clair Obscure Expedition 33 (December 2025)", "Clair Obscur: Expedition 33", "NomNom Figures", "", "Monoco & Noco"],
    ["2025-06 - Plaguebringers", "Original", "Fantasy of Grimdark", "", "Plaguebringers"],
    ["Bust", "Original", "ZEZ Studio", "Skeletor", "Skeletor - Bust"],
    ["Spawn - Gambody", "Spawn", "Gambody", "", "Spawn"],
    ["Hellboy (Hellboy)", "Hellboy", "BendyBuddies", "", "Hellboy"],
    ["373 Theo Tusklight", "Original", "Cast N Play", "2021-06 - Depths of Hell (372-385)", "Theo Tusklight"],
    // Left alone: nothing here is noise.
    ["K2-S0", "Star Wars", "X", "", "K2-S0"],
    ["Naruto Uzumaki", "Naruto", "X", "", "Naruto Uzumaki"],
    ["Darth Vader (Pre-Supported)", "Star Wars", "X", "", "Darth Vader (Pre-Supported)"],
    ["300", "300", "X", "", "300"],
    ["Wicked Witch", "Original", "Wicked", "", "Wicked Witch"],
  ]
  for (const [raw, license, creator, collection, expected] of cases) assert.equal(cleanName(raw, { license, creator, collection }), expected, raw)
})

test("families, spellings and collections", () => {
  assert.deepEqual(["Marvel", "NieR", "Naruto", "Alien - Predator", "Original", "No such thing", null].map(universeOf), ["comics", "games", "anime", "screen", "original", "other", "other"])
  assert.deepEqual([...licenseSpellings([{ license: "One Punch Man", n: 14 }, { license: "OPM", n: 2 }, { license: "Fire Emblem", n: 1 }, { license: "Fire Emblem Three Houses", n: 9 }, { license: "Dune", n: 1 }])], [["OPM", "One Punch Man"], ["Fire Emblem Three Houses", "Fire Emblem"]])
  assert.equal(collectionLabel("013 - The Adventure Bonus"), "The Adventure Bonus")
  assert.equal(collectionLabel("2021-06 - Depths of Hell (372-385)"), "Depths of Hell")
  for (const c of ["Uncategorized", "S", "Figure", "", null]) assert.equal(collectionLabel(c), null)
  assert.equal(collectionLabel("NomNom", { creator: "NomNom Figures" }), null)
})

test("a description is not a name, a lamp is not a figure", () => {
  assert.ok(saysNothing("A detailed 3D printed model of a Mandalorian figure standing on a rocky base"))
  assert.ok(!saysNothing("The Statue of Liberty"))
  assert.ok(isHousehold("80\u2019s Sole Planter") && isHousehold("Knights Bookend"))
  assert.ok(!isHousehold("Lightning McQueen") && !isHousehold("Dragon Helmet"))
})
