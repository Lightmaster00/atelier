import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import type Database from "better-sqlite3"
import { getSetting } from "../shared/db"
import { cleanTitle, fromSearchResult, siteOf } from "../shared/identify"
import type { Candidate } from "../shared/identify"

/**
 * Where the identification robot looks: the official APIs of the sites that
 * have one, with the user's own keys, and a self-hosted SearXNG for the rest
 * of the web. Slow on purpose, with a daily ceiling per source.
 */
const AGENT = "Atelier (self-hosted 3D library; +https://github.com/Lightmaster00/atelier)"

export class SourceError extends Error {
  constructor(message: string, readonly status = 0, readonly retryAfter = 0) { super(message) }
}

export interface Source { id: string; label: string; fields: Array<{ key: string; secret: boolean }>; gapMs: number; perDay: number; search(text: string, get: (key: string) => string): Promise<Candidate[]> }

async function json(url: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(url, { ...init, headers: { accept: "application/json", "user-agent": AGENT, ...init.headers }, signal: AbortSignal.timeout(20_000) })
    .catch((err) => { throw new SourceError((err as Error).name === "TimeoutError" ? "timeout" : "unreachable") })
  if (!res.ok) throw new SourceError(`HTTP ${res.status}`, res.status, Number(res.headers.get("retry-after")) || 0)
  return res.json().catch(() => { throw new SourceError("not JSON", res.status) })
}
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined)
const https = (v: unknown) => { const s = str(v); return s && /^https:\/\//i.test(s) ? s : undefined }
const list = (v: unknown): any[] => (Array.isArray(v) ? v : [])
export const plain = (html: unknown) =>
  str(typeof html === "string" ? html.replace(/<(br|\/p|\/li|\/h\d)[^>]*>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n") : undefined)?.slice(0, 2000)
const base = (key: string, fallback: string) => process.env[key] || fallback // tests point these at a local server

export const SOURCES: Source[] = [
  {
    id: "cults", label: "Cults3D", gapMs: 2500, perDay: 400,
    fields: [{ key: "cults_user", secret: false }, { key: "cults_key", secret: true }],
    async search(text, get) {
      const query = "query($q: String!) { creationsSearchBatch(query: $q, limit: 10) { results { name(locale: EN) url(locale: EN) illustrationImageUrl tags(locale: EN) creator { nick } } } }"
      const data = await json(base("ATELIER_CULTS_URL", "https://cults3d.com/graphql"), {
        method: "POST", body: JSON.stringify({ query, variables: { q: text } }),
        headers: { "content-type": "application/json", authorization: `Basic ${Buffer.from(`${get("cults_user")}:${get("cults_key")}`).toString("base64")}` },
      })
      if (data.errors?.length) throw new SourceError(String(data.errors[0].message).slice(0, 200))
      return list(data.data?.creationsSearchBatch?.results).map((r) => ({
        source: "cults", site: "Cults3D", title: str(r.name) ?? "", url: https(r.url) ?? "", creator: str(r.creator?.nick), image: https(r.illustrationImageUrl), tags: list(r.tags).filter((t) => typeof t === "string"),
      }))
    },
  },
  {
    id: "myminifactory", label: "MyMiniFactory", gapMs: 2000, perDay: 1000,
    fields: [{ key: "mmf_key", secret: true }],
    async search(text, get) {
      const data = await json(`${base("ATELIER_MMF_URL", "https://www.myminifactory.com")}/api/v2/search?${new URLSearchParams({ q: text, per_page: "10", key: get("mmf_key") })}`)
      return list(data.items).map((r) => {
        const images = list(r.images), main = images.find((i) => i.is_primary) ?? images[0]
        return {
          source: "myminifactory", site: "MyMiniFactory", title: str(r.name) ?? "", url: https(r.url) ?? "", creator: str(r.designer?.name) ?? str(r.designer?.username),
          image: https(main?.large?.url) ?? https(main?.original?.url) ?? https(main?.thumbnail?.url), description: str(r.description)?.slice(0, 2000) ?? plain(r.description_html),
          tags: list(r.tags).map((t) => (typeof t === "string" ? t : str(t?.name))).filter((t): t is string => !!t),
        }
      })
    },
  },
  {
    id: "thingiverse", label: "Thingiverse", gapMs: 1500, perDay: 2000,
    fields: [{ key: "thingiverse_token", secret: true }],
    async search(text, get) {
      const data = await json(`${base("ATELIER_THINGIVERSE_URL", "https://api.thingiverse.com")}/search/${encodeURIComponent(text)}?type=things&per_page=10`, { headers: { authorization: `Bearer ${get("thingiverse_token")}` } })
      return list(data.hits ?? data).map((r) => ({
        source: "thingiverse", site: "Thingiverse", title: str(r.name) ?? "", url: https(r.public_url) ?? "", creator: str(r.creator?.name),
        image: https(r.preview_image) ?? https(r.thumbnail), description: str(r.description)?.slice(0, 2000), tags: list(r.tags).map((t) => str(t?.name)).filter((t): t is string => !!t),
      }))
    },
  },
  {
    id: "searxng", label: "SearXNG", gapMs: 3000, perDay: 1500,
    fields: [{ key: "searxng_url", secret: false }],
    async search(text, get) {
      const root = get("searxng_url").replace(/\/+$/, "")
      const look = (more: Record<string, string>) => json(`${root}/search?${new URLSearchParams({ q: `${text} STL 3D print`, format: "json", ...more })}`)
      const data = await look({}).catch((err: SourceError) => { throw err.status === 403 ? new SourceError("json-disabled", 0) : err })
      // The picture search answers with photos to compare: the page behind the right one names the artist.
      const photos = await look({ categories: "images" }).catch(() => ({ results: [] }))
      const picture = (r: any) => https(r?.thumbnail_src) ?? https(r?.img_src)
      return [
        ...list(data.results).slice(0, 25).map(fromSearchResult),
        ...list(photos.results).slice(0, 40).map((r) => { const c = fromSearchResult(r); return c && picture(r) ? { ...c, image: picture(r) } : null }),
      ].filter((c): c is Candidate => !!c)
    },
  },
]

/** The picture search alone, every site included: the caller decides what it believes. Same engine, same daily ceiling. */
export const PICTURES: Source = {
  ...SOURCES.find((s) => s.id === "searxng")!,
  async search(text, get) {
    const data = await json(`${get("searxng_url").replace(/\/+$/, "")}/search?${new URLSearchParams({ q: text, format: "json", categories: "images" })}`).catch((err: SourceError) => { throw err.status === 403 ? new SourceError("json-disabled", 0) : err })
    return list(data.results).slice(0, 40).map((r): Candidate => ({ source: "web", site: siteName(r.url), title: str(r.title) ?? "", url: https(r.url) ?? "", image: https(r.img_src), thumb: https(r.thumbnail_src), description: str(r.content)?.slice(0, 300) })).filter((c) => c.image || c.thumb)
  },
}
const siteName = (url: unknown) => { try { return new URL(String(url)).hostname.replace(/^www\./, "") } catch { return "" } }

/** Settings first, then environment variables (ATELIER_CULTS_KEY…). */
export const credential = (db: Database.Database) => (key: string) => getSetting(db, key, "") || process.env[`ATELIER_${key.toUpperCase()}`] || ""
export const isReady = (db: Database.Database, s: Source) => s.fields.every((f) => credential(db)(f.key))

const PRIVATE = /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1?$|f[cd]|fe80|::ffff:)/i
/** Addresses come from the internet: they must never lead back into the home network. */
export async function isPublic(url: string): Promise<boolean> {
  try {
    const u = new URL(url)
    if (u.protocol !== "https:" || u.port) return false
    const host = u.hostname.replace(/^\[|\]$/g, "")
    const found = isIP(host) ? [{ address: host }] : await lookup(host, { all: true })
    return found.length > 0 && found.every((a) => !PRIVATE.test(a.address))
  } catch {
    return false
  }
}
/** Follows redirects by hand, checking each address. Null when there is nothing there; `sure` throws when nobody could tell. */
async function getPublic(url: string, accept: string, sure = false): Promise<Response | null> {
  for (let hop = 0; hop < 4; hop++) {
    if (!(await isPublic(url))) return null
    const res = await fetch(url, { redirect: "manual", headers: { accept, "user-agent": AGENT }, signal: AbortSignal.timeout(20_000) }).catch(() => null)
    if (sure && (!res || res.status === 429 || res.status >= 500)) throw new SourceError(res ? `HTTP ${res.status}` : "unreachable", res?.status)
    const next = res && res.status >= 300 && res.status < 400 ? res.headers.get("location") : null
    if (!next) return res?.ok ? res : null
    url = new URL(next, url).href
  }
  return null
}
async function body(res: Response, max: number): Promise<Buffer | null> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += c.length
    if (size > max) return null
    chunks.push(c)
  }
  return Buffer.concat(chunks)
}

/** Picture bytes and real format, checked on the content itself. */
export async function downloadImage(url: string): Promise<{ data: Buffer; ext: string } | null> {
  const res = await getPublic(url, "image/webp,image/png,image/jpeg")
  const data = res && (await body(res, 12_000_000).catch(() => null))
  const ext = data && imageExt(data)
  return data && ext ? { data, ext } : null
}
export function imageExt(d: Buffer): string | null {
  if (d.length < 200) return null
  if (d[0] === 0xff && d[1] === 0xd8) return ".jpg"
  if (d.subarray(1, 4).toString("latin1") === "PNG") return ".png"
  if (d.subarray(0, 4).toString("latin1") === "RIFF" && d.subarray(8, 12).toString("latin1") === "WEBP") return ".webp"
  return null
}

/** Rules for every robot (“User-agent: *”): is this path open? */
export function robotsAllow(text: string, pathname: string): boolean {
  let applies = false, inAgents = false, best = { length: -1, allow: true }
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i)
    if (!m) continue
    const key = m[1]!.toLowerCase(), value = m[2]!
    if (key === "user-agent") { applies = (inAgents && applies) || value === "*"; inAgents = true; continue }
    inAgents = false
    if (!applies || (key !== "allow" && key !== "disallow") || !value) continue
    const pattern = new RegExp("^" + value.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*").replace(/\\\$$/, "$"))
    if (pattern.test(pathname) && value.length > best.length) best = { length: value.length, allow: key === "allow" }
  }
  return best.allow
}
const robots = new Map<string, string | null>()

/**
 * The card a site publishes for link previews (title, author, picture).
 * MyMiniFactory and Thingiverse ask for their API to be used: never read here.
 */
export async function linkPreview(c: Candidate): Promise<Candidate> {
  const site = siteOf(c.url)
  if (!site || site.host === "myminifactory.com" || site.host === "thingiverse.com") return c
  const html = await openPage(c.url)
  return html ? readCard(html, c) : c
}
/** A page, when the site lets every robot read it. With `sure`, a site that does not answer is an error, not a missing page. */
export async function openPage(url: string, sure = false): Promise<string | null> {
  const u = new URL(url)
  if (!robots.has(u.origin)) {
    // A site that did not answer once is asked again next time.
    let res: Response | null
    try { res = await getPublic(`${u.origin}/robots.txt`, "text/plain", true) } catch (err) { if (sure) throw err; return null }
    robots.set(u.origin, res ? ((await body(res, 500_000).catch(() => null))?.toString("utf8") ?? null) : null)
  }
  const rules = robots.get(u.origin)
  if (rules == null || !robotsAllow(rules, u.pathname + u.search)) return null
  const res = await getPublic(url, "text/html", sure)
  return (res && (await body(res, 3_000_000).catch(() => null))?.toString("utf8")) || null
}
export function readCard(html: string, c: Candidate): Candidate {
  const meta = (name: string) => {
    const tag = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, "i"))?.[0]
    return plain(tag?.match(/content=(["'])([\s\S]*?)\1/i)?.[2])
  }
  let creator: string | undefined, image: string | undefined
  for (const [, text] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(text!)
      for (const node of [parsed, ...list(parsed), ...list(parsed?.["@graph"])]) {
        if (!/Product|CreativeWork|3DModel/.test(String(node?.["@type"]))) continue
        const who = [node.author, node.creator, node.brand].flat().find(Boolean)
        creator ??= str(typeof who === "string" ? who : who?.name)
        image ??= https([node.image].flat().map((i) => (typeof i === "string" ? i : i?.url ?? i?.contentUrl)).find(Boolean))
      }
    } catch { /* not our business */ }
  }
  const title = meta("og:title")
  const by = title?.match(/\sby\s+([^|・]+?)(\s*(\||・|\s-\s).*)?$/i)?.[1]?.trim()
  if (creator && siteOf(c.url)?.name.toLowerCase().startsWith(creator.toLowerCase())) creator = undefined // the shop, not the artist
  return { ...c, title: title ? cleanTitle(by ? title.replace(/\s+by\s[\s\S]*$/i, "") : title) || c.title : c.title, creator: c.creator ?? creator ?? by, image: c.image ?? image ?? [https(meta("og:image"))].find((i) => i && !/og[-_]?image|logo|default|placeholder/i.test(i.split("/").pop()!)), description: meta("og:description") ?? c.description }
}
