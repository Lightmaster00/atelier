import { chmodSync, chownSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { config } from "./config"

/**
 * The container often runs as root. What it creates in the library belongs to
 * the owner of the library, with the same rights: it stays editable from a
 * computer, through a network share.
 */
function give(file: string, like: { uid: number; gid: number; mode: number }) {
  const s = statSync(file)
  if (s.uid !== 0 && s.uid === like.uid) return
  chownSync(file, like.uid, like.gid)
  chmodSync(file, s.isDirectory() ? like.mode & 0o777 : like.mode & 0o666)
}

/** `inside`: everything in the folder too, not only the folder and the ones above it. */
export function handOver(dir: string, inside = false) {
  if (process.getuid?.() !== 0) return
  try {
    const root = path.resolve(config.libraryPath), like = statSync(root)
    const all = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); give(f, like); if (e.isDirectory()) all(f) } }
    if (inside) all(dir)
    for (let d = dir; d.startsWith(root + path.sep); d = path.dirname(d)) if (statSync(d).uid === 0 || d === dir) give(d, like)
  } catch (err) {
    console.warn(`[robot] rights of ${dir}: ${(err as Error).message}`)
  }
}
