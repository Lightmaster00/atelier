/**
 * Matching rules of the identification robot. Pure functions: what a local
 * folder name says, how close a page found on the internet is, and whether
 * that is certain enough to file the model without asking.
 */
export interface Candidate {
  source: string // "cults", "myminifactory", "thingiverse", "web"
  site: string // host shown to the user
  title: string
  url: string
  creator?: string
  image?: string
  description?: string
  tags?: string[]
}
export interface Local { name: string; creator: string | null; license: string | null; collection: string | null; files: string[] }
export interface Scored extends Candidate { score: number; why: Array<"creator" | "title" | "license" | "conflict"> }

export const normalize = (s: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
/** Same person or studio, whatever the spacing: “NomNom Figures” / “nomnomfigures”. */
const compact = (s: string) => normalize(s).replaceAll(" ", "")

const NOISE = new Set(("stl stls obj 3mf 3d file files model models modele print prints printed printing printable ready for the of and a an in on with by from to de la le les du des et un une pour " +
  "figure figurine figurines figures statue statuette miniature miniatures mini sculpture fanart fan art free download pack set kit assembly garage sfw nsfw version full hd new fdm sla resin supported presupported unsupported cut uncut split keyed copy repaired").split(" "))

export function words(s: string): string[] {
  return [...new Set(normalize(s).split(" ").filter((w) => w && !NOISE.has(w) && !/^v\d+$/.test(w)))]
}

const looseEqual = (a: string, b: string) => a === b || (a.length > 4 && b.length > 4 && (a === `${b}s` || b === `${a}s`))
const shared = (a: string[], b: string[]) => a.filter((x) => b.some((y) => looseEqual(x, y))).length

/** Does this text name the creator? Short names must stand alone as a word. */
export function mentions(text: string, creator: string): boolean {
  const c = normalize(creator)
  if (c.length < 3) return false
  if (` ${normalize(text)} `.includes(` ${c} `)) return true
  const k = compact(creator)
  return k.length >= 6 && compact(text).includes(k)
}
export const sameCreator = (a: string, b: string) => {
  const x = compact(a), y = compact(b)
  return x === y || (Math.min(x.length, y.length) >= 5 && (x.startsWith(y) || y.startsWith(x)))
}

export function score(local: Local, c: Candidate): Scored {
  const franchise = words(local.license && local.license !== "Original" ? local.license : "")
  const own = [...(local.creator ? words(local.creator) : []), ...(c.creator ? words(c.creator) : [])]
  const strip = (list: string[]) => list.filter((w) => !franchise.some((f) => looseEqual(f, w)) && !own.some((o) => looseEqual(o, w)))
  // A name made only of its franchise (“Star Wars”) keeps its words.
  const a = strip(words(local.name)), b = strip(words(c.title))
  const common = shared(a, b)
  const title = a.length && b.length ? 0.5 * ((2 * common) / (a.length + b.length)) + 0.5 * (common / a.length) : 0

  const text = [local.name, local.collection ?? "", ...local.files.slice(0, 200)].join(" / ")
  const known = !!(c.creator && local.creator && sameCreator(local.creator, c.creator))
  const evidence = known || !!(c.creator && mentions(text, c.creator))
  const conflict = !!(c.creator && local.creator && !known)
  const about = words([c.title, c.description ?? "", ...(c.tags ?? [])].join(" "))
  const license = franchise.length > 0 && shared(franchise, about) === franchise.length

  const why: Scored["why"] = []
  if (evidence) why.push("creator")
  if (title >= 0.6) why.push("title")
  if (license) why.push("license")
  if (conflict) why.push("conflict")
  const total = 0.6 * title + (evidence ? 0.3 : 0) + (license ? 0.1 : 0) - (conflict ? 0.4 : 0)
  return { ...c, score: Math.round(Math.max(0, Math.min(1, total)) * 100) / 100, why }
}

export function rank(local: Local, candidates: Candidate[]): Scored[] {
  const seen = new Set<string>()
  return candidates.map((c) => score(local, c)).filter((c) => c.score >= 0.25)
    .sort((a, b) => b.score - a.score || Number(!!b.image) - Number(!!a.image))
    .filter((c) => { const key = c.url.replace(/[?#].*$/, ""); return seen.has(key) ? false : !!seen.add(key) })
    .slice(0, 8)
}

/**
 * The match that needs no human: the folder itself names the creator and the
 * title agrees; or a long, precise title about the right franchise, with no
 * other creator selling something close.
 */
export function certain(local: Local, ranked: Scored[]): Scored | null {
  const best = ranked[0]
  if (!best?.creator || best.why.includes("conflict")) return null
  const titleOf = (c: Scored) => (c.score - (c.why.includes("creator") ? 0.3 : 0) - (c.why.includes("license") ? 0.1 : 0)) / 0.6
  const rivals = ranked.slice(1).filter((c) => c.creator && !sameCreator(c.creator, best.creator!))
  if (best.why.includes("creator")) return titleOf(best) >= 0.6 ? best : null
  const precise = words(local.name).filter((w) => !words(local.license ?? "").includes(w)).length >= 3
  return precise && best.why.includes("license") && titleOf(best) >= 0.92 && !rivals.some((r) => titleOf(r) >= 0.7) ? best : null
}

/** What to type in a search box. */
export function searchText(local: Local): string {
  const name = words(local.name).slice(0, 8)
  const extra = [...(local.creator ? words(local.creator) : []), ...(local.license && local.license !== "Original" ? words(local.license) : [])]
  return [...name, ...extra.filter((w) => !name.includes(w))].slice(0, 12).join(" ")
}

/** “- Sanix” at the end of many names is a creator, even one never seen before. */
export function recurringCreators(models: Array<{ name: string; license: string | null }>, atLeast = 5): string[] {
  const licenses = new Set(models.map((m) => compact(m.license ?? "")))
  const found = new Map<string, { label: string; n: number }>()
  for (const { name } of models) {
    const tail = name.match(/\s[-–|]\s*([\p{L}\p{N}][\p{L}\p{N} .&']{2,30})$/u)?.[1]?.trim()
    if (!tail || words(tail).length === 0 || words(tail).length > 3 || licenses.has(compact(tail)) || !/\p{L}{3}/u.test(tail)) continue
    const entry = found.get(compact(tail)) ?? { label: tail, n: 0 }
    entry.n++
    found.set(compact(tail), entry)
  }
  return [...found.values()].filter((e) => e.n >= atLeast).map((e) => e.label)
}

/** Creator written in the name (“… - Gambody”, “3DMomoji - …”) or in the collection. */
export function creatorFromText(local: Local, known: string[]): string | null {
  const sorted = known.filter((c) => compact(c).length >= 4).sort((a, b) => b.length - a.length)
  const inCollection = sorted.find((c) => ` ${normalize(local.collection ?? "")} `.includes(` ${normalize(c)} `))
  if (inCollection) return inCollection
  const ends = [local.name.match(/(?:\s[-–|]\s*|\()([^-–|()]+)\)?\s*$/)?.[1], local.name.match(/^([^-–|()]+)\s[-–|]\s/)?.[1]]
  for (const end of ends) {
    const hit = end && sorted.find((c) => compact(c) === compact(end))
    if (hit) return hit
  }
  return null
}

/** Official title without the shop's decoration. */
export function cleanTitle(title: string): string {
  return title
    .replace(/\s*[|・]\s*(cults|printables(\.com)?|thingiverse|makerworld|myminifactory|cgtrader|gambody|patreon|gumroad|download .*)\b.*$/i, "")
    .replace(/^(3d (printable|print|file|model)s?|stl file|free stl)\s+/i, "")
    .replace(/\s+[-–]?\s*(free )?(3d print(ing|able)?|stl)( (files?|models?|figurine|miniature|assembly))*\s*$/i, "")
    .replace(/\s+/g, " ").trim().slice(0, 120)
}

/** One folder name, valid on every system: Windows and SMB refuse some characters and a final dot. */
export function folderName(name: string): string {
  return name.normalize("NFC").replace(/[/\\:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 120).trim() || "-"
}

const SITES: Array<{ host: string; name: string; creator?: string }> = [
  { host: "cults3d.com", name: "Cults3D" }, { host: "myminifactory.com", name: "MyMiniFactory" }, { host: "thingiverse.com", name: "Thingiverse" },
  { host: "printables.com", name: "Printables" }, { host: "makerworld.com", name: "MakerWorld" }, { host: "gambody.com", name: "Gambody", creator: "Gambody" },
  { host: "cgtrader.com", name: "CGTrader" }, { host: "patreon.com", name: "Patreon" }, { host: "gumroad.com", name: "Gumroad" }, { host: "artstation.com", name: "ArtStation" },
  { host: "loot-studios.com", name: "Loot Studios", creator: "Loot Studios" }, { host: "thangs.com", name: "Thangs" },
]
export function siteOf(url: string) {
  try {
    const u = new URL(url)
    if (u.protocol !== "https:" && u.protocol !== "http:") return null
    return SITES.find((s) => u.hostname === s.host || u.hostname.endsWith(`.${s.host}`)) ?? null
  } catch {
    return null
  }
}

/** A search engine result, when it leads to a known 3D model site. */
export function fromSearchResult(r: { url?: unknown; title?: unknown; content?: unknown }): Candidate | null {
  if (typeof r.url !== "string" || typeof r.title !== "string") return null
  const site = siteOf(r.url)
  // Home, search and tag pages name no model.
  if (!site || new URL(r.url).pathname.length < 4 || /\/(search|tags?|categor(y|ies)|collections?)(\/|$|\?)/i.test(r.url)) return null
  const by = r.title.match(/^(.*?)\s+by\s+([^|・]+?)(\s*(\||・|\s-\s).*)?$/i)
  const title = cleanTitle(by ? by[1]! : r.title)
  if (!title) return null
  return { source: "web", site: site.name, title, url: r.url, creator: site.creator ?? by?.[2]?.trim(), description: typeof r.content === "string" ? r.content.slice(0, 1000) : undefined }
}
