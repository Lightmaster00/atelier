import { createReadStream } from "node:fs"
import { ensureThumb } from "../../../robot/thumbs"

/** Small copy of a photo. Its address changes with the picture: the browser keeps it for good. */
export default defineEventHandler(async (event) => {
  const file = await ensureThumb(getRouterParam(event, "key") ?? "")
  if (!file) throw createError({ statusCode: 404, statusMessage: "no such picture" })
  setResponseHeader(event, "cache-control", "private, max-age=31536000, immutable")
  setResponseHeader(event, "content-type", "image/webp")
  return sendStream(event, createReadStream(file))
})
