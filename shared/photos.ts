import type Database from "better-sqlite3"
import { compact, looseEqual, mentions, normalize, words } from "./identify"
import type { Candidate } from "./identify"

/** Photos found on the internet for the models that only lack one. */
export interface PhotoJob { model_id: number; status: "found" | "none" | "refused"; page: string | null; site: string | null; file: string | null }
export function ensurePhotoJobs(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS photo_jobs (
    model_id INTEGER PRIMARY KEY REFERENCES models(id) ON DELETE CASCADE, status TEXT NOT NULL,
    page TEXT, site TEXT, file TEXT, hash TEXT, checked_at TEXT NOT NULL DEFAULT (datetime('now')))`)
}
export function photoJob(db: Database.Database, id: number): PhotoJob | null {
  ensurePhotoJobs(db)
  return (db.prepare("SELECT model_id, status, page, site, file FROM photo_jobs WHERE model_id = ?").get(id) as PhotoJob | undefined) ?? null
}

const slug = (s: string) => s.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
const bare = (s: string) => s.replace(/^\s*3d[- ]printed\s+/i, "")

/** Studios with one public page per model: where it is, and the photo it shows under that very name. */
export interface Studio { creator: string; site: string; pages(name: string): string[]; read(html: string, name: string): string | null }
export const STUDIOS: Studio[] = [
  {
    creator: "Stlflix", site: "stlflix.com",
    // Older pages cut the apostrophe (“gurak-s-cooking-set”); two models of one name are told apart by a number.
    pages: (name) => [...new Set([slug(name), slug(bare(name)), slug(name.replace(/['’]/g, " ")), `${slug(name)}-1`])].filter((s) => /[a-z]/.test(s)).map((s) => `https://platform.stlflix.com/product/${s}`),
    read(html, name) {
      const title = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, "").replace(/&#0?39;|&#x27;/gi, "'").replace(/&amp;/g, "&")
      if (!title || compact(bare(title)) !== compact(bare(name))) return null
      const url = html.match(/https:\/\/stlflix\.b-cdn\.net\/(?!bolacha)[\w%.-]+\.(?:jpe?g|png|webp)/i)?.[0]
      return url ? `${url}?format=webp&width=1400` : null
    },
  },
]
export const studioOf = (creator: string | null) => STUDIOS.find((s) => creator && compact(s.creator) === compact(creator)) ?? null

/** Words that say nothing of what the model is. */
const PLAIN = /^(3d|2d|stl|stls|obj|3mf|lys|file|files|digital|download|print|prints|printed|printing|printable|printables|model|models|design|mini|minis|miniature|miniatures|figure|figurine|figurines|tabletop|wargame|wargaming|dnd|rpg|ttrpg|pathfinder|resin|fdm|unpainted|painted|scale|\d+mm|\d{4,}|pre|supported|presupported|the|a|an|of|and|for|to|in|on|with|from|by|at|free|new|image|photo|cover|preview|render|jpg|jpeg|png|webp|html)$/
/**
 * Is this picture of that very model? The studio must be named by the title or
 * the address, and one of them must hold the name of the model and no other
 * word: a “Viking King” is not the “King”, nor a “Skeleton Dog” the “Dog”.
 */
export function depicts(c: Candidate, name: string, creator: string): boolean {
  const tells = (w: string) => (w.length > 1 || /\d/.test(w)) && !PLAIN.test(w)
  const wanted = words(name).filter(tells), own = normalize(name).split(" ")
  if (!wanted.length || !mentions(normalize(`${c.title} ${host(c.url)} ${decodeURIComponent(safe(c.url))}`), creator)) return false
  const studio = normalize(creator).split(" ")
  const exact = (text: string) => {
    const said = normalize(text).split(" ").filter((w) => tells(w) && !studio.some((s) => looseEqual(s, w)))
    return wanted.every((w) => said.some((h) => looseEqual(h, w))) && said.every((h) => own.some((w) => looseEqual(h, w)))
  }
  // “Goblin King - Loot Studios | Dungeon release”: any run of parts of the title may be the name.
  const parts = c.title.split(/\s[-–—]\s|[|:,;()[\]•・]|\sby\s|\sfrom\s/i).filter((p) => p.trim()).slice(0, 7)
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j <= parts.length; j++) if (exact(parts.slice(i, j).join(" "))) return true
  return exact(decodeURIComponent(safe(c.url).split("/").filter(Boolean).pop() ?? "").replace(/\.\w{2,4}$/, ""))
}
const host = (url: string) => { try { return new URL(url).hostname.replace(/[.-]/g, " ") } catch { return "" } }
const safe = (url: string) => { try { return new URL(url).pathname.replace(/%(?![0-9a-f]{2})/gi, "%25") } catch { return "" } }
