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
    pages: (name) => [...new Set([slug(name), slug(bare(name))])].filter(Boolean).map((s) => `https://platform.stlflix.com/product/${s}`),
    read(html, name) {
      const title = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, "").replace(/&#0?39;|&#x27;/gi, "'").replace(/&amp;/g, "&")
      if (!title || compact(bare(title)) !== compact(bare(name))) return null
      const url = html.match(/https:\/\/stlflix\.b-cdn\.net\/(?!bolacha)[\w%.-]+\.(?:jpe?g|png|webp)/i)?.[0]
      return url ? `${url}?format=webp&width=1400` : null
    },
  },
]
export const studioOf = (creator: string | null) => STUDIOS.find((s) => creator && compact(s.creator) === compact(creator)) ?? null

const MANY = /\b(bundle|bundles|collection|subscription|pack|packs|set|sets|all|release|patreon rewards|lot)\b/
/** Is this picture of that very model? The studio must be named, and every word of the name. */
export function depicts(c: Candidate, name: string, creator: string): boolean {
  const said = normalize([c.title, decodeURIComponent(safe(c.url)), c.description ?? ""].join(" "))
  const headline = normalize([c.title, safe(c.url).split("/").pop() ?? "", safe(c.image ?? "").split("/").pop() ?? ""].join(" ")).split(" ")
  const wanted = words(name).filter((w) => w.length > 1)
  if (!wanted.length || !mentions(said, creator)) return false
  if (MANY.test(normalize(c.title)) && !MANY.test(normalize(name))) return false
  return wanted.every((w) => headline.some((h) => looseEqual(h, w)))
}
const safe = (url: string) => { try { return new URL(url).pathname.replace(/%(?![0-9a-f]{2})/gi, "%25") } catch { return "" } }
