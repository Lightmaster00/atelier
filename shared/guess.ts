import type { Local } from "./identify"
import { creatorFromText, normalize } from "./identify"
import { licenseKey } from "./names"

/** What the name of a dropped file or folder says about the model. Pure functions. */
const compact = (s: string) => normalize(s).replaceAll(" ", "")
/** Franchises that are also plain words: not enough on their own. */
const PLAIN = new Set("control portal horizon destiny persona original bishop dispatch dawn halo hades rocky matrix tron saw dune fate alien predator avatar conan control firefly histoire bible sonic hitman overlord hololive".split(" "))
const NOTHING = /^(\d+|[0-9a-f]{12,}|new folder|nouveau dossier|untitled.*|sans titre.*|files?|stls?|models?|parts?|download|archive|final|print|3d|images?|supported|unsupported)$/i

/** “naruto-sage-mode-1234567.zip” → “naruto sage mode”. */
export function dropName(raw: string): string {
  let name = raw.normalize("NFC").replace(/\.(zip|rar|7z|tar|tgz|gz|stl|obj|3mf|ply|amf|off|glb|gltf)$/i, "").replace(/^\d{10,}[-_ ]+/, "")
    .replace(/\s*\(\d\)$/, "")
  if (!/\s/.test(name)) name = name.replace(/[-+.]/g, " ")
  return name.replaceAll("_", " ").replace(/\s*[-–]?\s+\d{5,}$/, "").replace(/\s+(stl|3mf|obj)( files?)?$/i, "").replace(/\s+/g, " ").trim()
}
/** “A detailed 3D printed model of a…”: a description, not a name. */
const SENTENCE = /^(an?|the)\s.*\b(model|figure|figurine|statue|bust)\s+of\b/i
export const saysNothing = (name: string) => !name || NOTHING.test(name.trim()) || (SENTENCE.test(name.trim()) && name.trim().split(/\s+/).length > 7)

/** Lamps, vases, holders and boxes are things for the house, whoever drew them. */
const HOUSEHOLD = /\b(vases?|planters?|lamps?|lights?|holders?|hangers?|racks?|coasters?|bookends?|bookmarks?|organi[sz]ers?|storage|box(?:es)?|baskets?|bowls?|mugs?|candles?|candlesticks?|incense|grinder|door ?stoppers?|door ?knockers?|door ?tag|trinket|piggy bank|calendar|crate|dispensers?|pencil|pen cup|soap dish|bird feeder|plant waterer|watering can|key ?holders?|toothbrush|paper ?weight|frames?|dock|stand|clock|tray)\b/i
export const isHousehold = (name: string) => HOUSEHOLD.test(name)

/** “Iron Man Marvel” → “Iron Man”: the folder above already says it. */
export function withoutLicense(name: string, license: string): string {
  const words = name.split(" "), n = license.trim().split(/\s+/).length
  return license && words.length > n && licenseKey(words.slice(-n).join(" ")) === licenseKey(license) ? words.slice(0, -n).join(" ").replace(/[\s–-]+$/, "") : name
}

const within = (text: string, words: string) => ` ${text} `.includes(` ${words} `)

/**
 * Franchise named in a text, among those of the library; else the one of the
 * character, when every model of that character agrees.
 */
export function licenseFromText(text: string, licenses: string[], characters: Array<{ name: string; license: string }>): string | null {
  const t = normalize(text)
  const named = licenses.filter((l) => { const n = normalize(l); return n.length >= 4 && !PLAIN.has(n) && l !== "Original" && within(t, n) })
    .sort((a, b) => b.length - a.length)[0]
  if (named) return named
  const found = characters.filter((c) => { const n = normalize(c.name); return n.length >= 4 && !PLAIN.has(n) && within(t, n) })
  return found.length && new Set(found.map((c) => licenseKey(c.license))).size === 1 ? found[0]!.license : null
}

export function creatorOf(local: Local, known: string[]): string | null {
  const hit = creatorFromText(local, known)
  if (hit) return hit
  const text = normalize(local.name)
  return known.filter((c) => compact(c).length >= 6 && normalize(c) !== normalize(local.license ?? "") && (within(text, `by ${normalize(c)}`) || (compact(c).length >= 8 && within(text, normalize(c)))))
    .sort((a, b) => b.length - a.length)[0] ?? null
}
