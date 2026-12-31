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
  thumb?: string // the same, small, kept by the search engine
  description?: string
  tags?: string[]
  same?: boolean // its picture is one of the pictures of the model
}
export interface Local { name: string; creator: string | null; license: string | null; collection: string | null; files: string[] }
export interface Scored extends Candidate { score: number; why: Array<"picture" | "creator" | "title" | "license" | "conflict"> }

export const normalize = (s: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
/** Same person or studio, whatever the spacing: “NomNom Figures” / “nomnomfigures”. */
export const compact = (s: string) => normalize(s).replaceAll(" ", "")

const NOISE = new Set(("stl stls obj 3mf 3d file files model models modele print prints printed printing printable ready for the of and a an in on with by from to de la le les du des et un une pour " +
  "figure figurine figurines figures statue statuette miniature miniatures mini sculpture fanart fan art free download pack set kit assembly garage sfw nsfw version full hd new fdm sla resin supported presupported unsupported cut uncut split keyed copy repaired").split(" "))

export function words(s: string): string[] {
  return [...new Set(normalize(s).split(" ").filter((w) => w && !NOISE.has(w) && !/^v\d+$/.test(w)))]
}

export const looseEqual = (a: string, b: string) => a === b || (a.length > 4 && b.length > 4 && (a === `${b}s` || b === `${a}s`))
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
  const a = strip(words(local.name))
  const closeness = (other: string) => {
    const b = strip(words(other)), common = shared(a, b)
    return a.length && b.length ? 0.5 * ((2 * common) / (a.length + b.length)) + 0.5 * (common / a.length) : 0
  }
  // The address keeps the first title of a page that was since renamed or translated.
  const title = Math.max(closeness(c.title), closeness(slugOf(c.url)))

  const text = [local.name, local.collection ?? "", ...local.files.slice(0, 200)].join(" / ")
  const known = !!(c.creator && local.creator && sameCreator(local.creator, c.creator))
  const evidence = known || !!(c.creator && mentions(text, c.creator))
  const conflict = !!(c.creator && local.creator && !known)
  const about = words([c.title, c.description ?? "", ...(c.tags ?? [])].join(" "))
  const license = franchise.length > 0 && shared(franchise, about) === franchise.length

  const why: Scored["why"] = []
  if (c.same) why.push("picture")
  if (evidence) why.push("creator")
  if (title >= 0.6) why.push("title")
  if (license) why.push("license")
  if (conflict) why.push("conflict")
  const total = (c.same ? 0.6 : 0) + 0.6 * title + (evidence ? 0.3 : 0) + (license ? 0.1 : 0) - (conflict ? 0.4 : 0)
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
 * The match that needs no human: the same photo; or the folder itself names the
 * creator and the title agrees; or a long, precise title about the right franchise, with no
 * other creator selling something close.
 */
export function certain(local: Local, ranked: Scored[]): Scored | null {
  const best = ranked.find((c) => c.same && c.creator) ?? ranked[0]
  // The same photo under two names: someone copied the other, nobody can tell who.
  if (best?.same && best.creator) return best.why.includes("conflict") || ranked.some((c) => c.same && c.creator && !sameCreator(c.creator, best.creator!)) ? null : best
  if (!best?.creator || best.why.includes("conflict")) return null
  const titleOf = (c: Scored) => (c.score - (c.why.includes("creator") ? 0.3 : 0) - (c.why.includes("license") ? 0.1 : 0)) / 0.6
  const rivals = ranked.slice(1).filter((c) => c.creator && !sameCreator(c.creator, best.creator!))
  if (best.why.includes("creator")) return titleOf(best) >= 0.6 ? best : null
  const precise = words(local.name).filter((w) => !words(local.license ?? "").includes(w)).length >= 3
  return precise && best.why.includes("license") && titleOf(best) >= 0.92 && !rivals.some((r) => titleOf(r) >= 0.7) ? best : null
}

/**
 * What the files inside say: “helmet_by_do3d.stl”, “Files Sanix/…”, or Gambody's
 * numbering (“467_1_3_body.stl”) and licence sheet. One creator for most of the
 * parts, or nobody. In a folder of folders, each one has to carry the signature:
 * “Doom” with one Gambody figure among three others is a bundle.
 */
export function creatorInside(files: string[], known: string[]): string | null {
  const parts = files.filter((f) => /\.(stl|obj|3mf|step|stp|lys|chitubox|zip|7z|rar)$/i.test(f))
  if (!parts.length) return null
  const signs = known.filter((c) => { const k = compact(c); return k.length >= 7 || (k.length >= 4 && /\d/.test(k)) }).map((c) => ({ c, n: normalize(c), k: compact(c) })).sort((a, b) => b.k.length - a.k.length)
  const short = known.map((c) => ({ c, n: normalize(c) })).filter((x) => x.n.length >= 4)
  const gambody = known.find((c) => compact(c) === "gambody") ?? "Gambody"
  const signature = (f: string) => {
    const text = ` ${normalize(f)} `, tight = text.replaceAll(" ", "")
    return signs.find((s) => text.includes(` ${s.n} `) || (s.k.length >= 9 && tight.includes(s.k)))?.c
      ?? short.find((s) => text.includes(` by ${s.n} `))?.c
      ?? (/^\d{2,4}_\d{1,3}_\d{1,3}_[a-z]/i.test(f.split("/").at(-1)!) ? gambody : null)
  }
  // One wrapper around everything is no group.
  let cut = 0
  while (parts.every((f) => f.split("/").length > cut + 2 && f.split("/")[cut] === parts[0]!.split("/")[cut])) cut++
  const groups = new Map<string, string[]>()
  for (const f of parts) { const at = f.split("/"), g = at.length > cut + 1 ? at[cut]! : ""; groups.get(g)?.push(f) ?? groups.set(g, [f]) }
  let who: string | null = null
  for (const group of groups.values()) {
    const votes = new Map<string, number>()
    for (const f of group) { const c = signature(f); if (c) votes.set(c, (votes.get(c) ?? 0) + 1) }
    const [best, second] = [...votes].sort((a, b) => b[1] - a[1])
    if (!best || best[1] < group.length * 0.5 || (second && second[1] >= Math.max(1, group.length * 0.1)) || (who && who !== best[0])) { who = null; break }
    who = best[0]
  }
  return who ?? (groups.size === 1 && !parts.some(signature) && files.some((f) => /1_regular_permission_for_personal_use\.pdf$/i.test(f)) ? gambody : null)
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
  // “Do3D Crane Gauntlet”, “Cleopatra CA3D”: no dash, but a signature that is no ordinary word.
  const all = normalize(local.name).split(" ")
  const signature = (w: string) => w.length >= 4 && ((/\d/.test(w) && /\p{L}/u.test(w)) || w.length >= 12)
  for (const w of [all[0]!, all.at(-1)!]) {
    if (all.length < 2 || !signature(w)) continue
    const hit = sorted.find((c) => compact(c) === w) ?? sorted.find((c) => normalize(c).split(" ")[0] === w)
    if (hit) return hit
  }
  return null
}

const SHOPS = "cults ?3d|cults|printables(?:\\.com)?|thingiverse|makerworld|my ?mini ?factory|cgtrader|gambody|patreon|gumroad|thangs|artstation"
const TAIL = new RegExp(`\\s*(?:[|・:]|\\s[-–])\\s*(?:(?:${SHOPS})\\b.*|download .*|(?:free )?(?:stl|3mf|obj|3d)(?: (?:stl|3mf))? (?:files?|models?|print(?:ing|able)?)\\b.*|free 3d .*|\\.{3})$`, "i")
/** Official title without the shop's decoration. */
export function cleanTitle(title: string): string {
  title = title.replace(/[⭐★✨🔥]/gu, "").trim()
  for (let before = ""; before !== title;) { before = title; title = title.replace(TAIL, "").replace(/\s*(\.{3}|…)$/, "").trim() }
  return title
    .replace(/\s*[|・]\s*(cults|printables(\.com)?|thingiverse|makerworld|myminifactory|cgtrader|gambody|patreon|gumroad|download .*)\b.*$/i, "")
    .replace(/^(3d (printable|print|file|model)s?|stl file|free stl|fichier stl)\s+/i, "")
    .replace(/\s+[-–]?\s*(free )?(3d print(ing|able)?|stl)( (files?|models?|figurine|miniature|assembly))*\s*$/i, "")
    .replace(/\s+/g, " ").trim().slice(0, 120)
}

/** One folder name, valid on every system: Windows and SMB refuse some characters and a final dot. */
export function folderName(name: string): string {
  return name.normalize("NFC").replace(/[/\\:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 120).trim() || "-"
}

/** `page`: the addresses that show one model. Tags, searches, profiles and other people's prints are not. */
const SITES: Array<{ host: string; name: string; page: RegExp; creator?: string }> = [
  { host: "cults3d.com", name: "Cults3D", page: /^\/[a-z-]+\/(?!tags|users|design-collections|collections|search|categories)[^/]+\/[^/]+\/[^/]+$/ },
  { host: "myminifactory.com", name: "MyMiniFactory", page: /\/object\/[^/]+$/ },
  { host: "thingiverse.com", name: "Thingiverse", page: /^\/thing:\d+/ },
  { host: "printables.com", name: "Printables", page: /\/model\/\d+/ },
  { host: "makerworld.com", name: "MakerWorld", page: /\/models\/\d+/ },
  { host: "gambody.com", name: "Gambody", creator: "Gambody", page: /^\/(premium|3d-models)\/[^/]+$/ },
  { host: "cgtrader.com", name: "CGTrader", page: /\/(free-)?3d(-print)?-models\/[^/]+\/[^/]+\/[^/]+$/ },
  { host: "patreon.com", name: "Patreon", page: /\/posts\/[^/]+$/ },
  { host: "gumroad.com", name: "Gumroad", page: /^\/l\/[^/]+/ },
  { host: "artstation.com", name: "ArtStation", page: /\/(artwork|projects)\/[^/]+$/ },
  { host: "loot-studios.com", name: "Loot Studios", creator: "Loot Studios", page: /^\/.{4,}/ },
  { host: "thangs.com", name: "Thangs", page: /\/3d-model\/[^/]+$/ },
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
/** “…/478792-at-rex-jurassic-wars/files” → “at rex jurassic wars”. */
function slugOf(url: string): string {
  try {
    const part = decodeURIComponent(new URL(url).pathname).replace(/\/(files|related|comments|remixes|makes|user-gcodes)\/?$/, "").replace(/\/$/, "").split("/").at(-1)!
    return part.split(/[-_ ]+/).filter((w) => !/^\d{4,}$/.test(w) && !/^[0-9a-f]{8,}$/.test(w)).join(" ")
  } catch {
    return ""
  }
}

/** A search engine result, when it leads to a known 3D model site. */
export function fromSearchResult(r: { url?: unknown; title?: unknown; content?: unknown }): Candidate | null {
  if (typeof r.url !== "string" || typeof r.title !== "string") return null
  const site = siteOf(r.url)
  if (!site) return null
  const u = new URL(r.url)
  u.hash = u.search = ""
  u.pathname = u.pathname.replace(/\/(files|related|comments|remixes|makes|user-gcodes)\/?$/, "").replace(/(.)\/$/, "$1")
  if (!site.page.test(u.pathname)) return null
  const by = r.title.match(/^(.*?)\s+by\s+([^|・]+?)(\s*(\||・|\s-\s).*)?$/i)
  const title = cleanTitle(by ? by[1]! : r.title)
  if (!title) return null
  const content = typeof r.content === "string" ? r.content.slice(0, 1000) : undefined
  // Cults3D and MakerWorld name the artist in the summary, Thangs in the address.
  const maker = content?.match(/\b(?:3D printer made|3D print file designed) by\s+(.{2,40}?)\.(?:\s|$)/i)?.[1]
    ?? (site.host === "thangs.com" ? decodeURIComponent(u.pathname.match(/\/designer\/([^/]+)\//)?.[1] ?? "") : "")
  const signed = by?.[2]?.trim()
  const creator = site.creator || maker || (signed && !/(\.{3}|…)$/.test(signed) ? signed : undefined)
  return { source: "web", site: site.name, title, url: u.href, creator, description: content }
}
