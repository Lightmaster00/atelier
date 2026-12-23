import { createReadStream, existsSync } from "node:fs"
import path from "node:path"

const KEY = /^[0-9a-f]{40}\.(atp|png)$/

/** Path of a robot-made file in appdata, or null. The key comes from the database but is checked anyway. */
export function previewFile(key: string | null | undefined): string | null {
  if (!key || !KEY.test(key)) return null
  const file = path.join(path.resolve(process.env.ATELIER_APPDATA ?? "./appdata"), "previews", key.slice(0, 2), key)
  return existsSync(file) ? file : null
}

/** The address holds the content key: the browser can keep it for good. */
export function sendPreview(event: Parameters<typeof setResponseHeader>[0], file: string) {
  setResponseHeader(event, "cache-control", "private, max-age=31536000, immutable")
  if (file.endsWith(".png")) setResponseHeader(event, "content-type", "image/png")
  else {
    setResponseHeader(event, "content-type", "application/octet-stream")
    setResponseHeader(event, "content-encoding", "gzip")
  }
  return sendStream(event, createReadStream(file))
}
