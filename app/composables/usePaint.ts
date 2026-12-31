/** One colour per model or universe: the ground behind it and the resin it is drawn in. */
export interface Paint { ground: string; resin: string }
const PAINTS: Paint[] = [
  { ground: "#12361f", resin: "#7ddb98" },
  { ground: "#4a0f0a", resin: "#ff6552" },
  { ground: "#0f2258", resin: "#6f9bff" },
  { ground: "#52300a", resin: "#ffb868" },
  { ground: "#2e2650", resin: "#d6c6ff" },
  { ground: "#0b3d3a", resin: "#58d3ca" },
  { ground: "#521135", resin: "#ff79b3" },
  { ground: "#3a342b", resin: "#fff1d3" },
  { ground: "#443a06", resin: "#ffe04a" },
  { ground: "#12364a", resin: "#a9dbff" },
  { ground: "#501c0b", resin: "#ff8757" },
]
export function paintOf(key: number | string): Paint {
  let n = 7
  for (const c of String(key)) n = Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0
  return PAINTS[((n ^ (n >>> 13)) >>> 0) % PAINTS.length]!
}
export const paintStyle = (p: Paint) => ({ "--ground": p.ground, "--resin": p.resin })
/** The page on screen may colour the bar at the top. */
export const useGround = () => useState<string | null>("atelier-ground", () => null)
