import path from "node:path"

/**
 * Names of the files inside a model folder: lowercase, words joined by “_”,
 * without the signature of the creator. Letters of every alphabet are kept.
 */
const compact = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")

export function cleanStem(stem: string, creator?: string | null): string {
  const latin = stem.normalize("NFKD").replace(/(\p{Script=Latin})\p{M}+/gu, "$1").normalize("NFC")
  let words = latin.toLowerCase().replace(/['’`]/g, "").split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)
  const signature = creator ? compact(creator) : ""
  if (signature.length >= 5) {
    for (let n = 1; n < words.length; n++) {
      const rest = (list: string[]) => list.some((w) => /\p{L}/u.test(w))
      if (compact(words.slice(0, n).join("")) === signature && rest(words.slice(n))) { words = words.slice(n); break }
      if (compact(words.slice(-n).join("")) === signature && rest(words.slice(0, -n))) { words = words.slice(0, -n); break }
    }
  }
  return words.join("_").slice(0, 120) || stem
}

/** [from, to] for the files to rename. Never two files under one name, whatever the case. */
export function renamePlan(files: string[], renamed: (ext: string) => boolean, creator?: string | null): Array<[string, string]> {
  // These formats name the files they come with: renaming one breaks the other.
  if (files.some((f) => /\.(mtl|gltf)$/i.test(f))) return []
  const taken = new Map<string, number>()
  const count = (f: string, by: number) => taken.set(f.toLowerCase(), (taken.get(f.toLowerCase()) ?? 0) + by)
  for (const f of files) count(f, 1)
  const plan: Array<[string, string]> = []
  for (const from of [...files].sort()) {
    const { dir, name, ext } = path.posix.parse(from)
    if (!renamed(ext.toLowerCase())) continue
    const stem = cleanStem(name, creator), low = ext.toLowerCase()
    if (stem + low === name + ext) continue
    const at = (n: number) => path.posix.join(dir, `${stem}${n > 1 ? `_${n}` : ""}${low}`)
    count(from, -1)
    let n = 1
    while (taken.get(at(n).toLowerCase())) n++
    const to = at(n)
    count(to, 1)
    if (to === from) continue
    plan.push([from, to])
  }
  return plan
}
