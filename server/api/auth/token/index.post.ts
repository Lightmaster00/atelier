import { createApiToken } from "../../../utils/auth"

/** Per-device access token (third-party API, future mobile) — returned in clear text once. */
export default defineEventHandler(async (event) => {
  const user = event.context.user as { id: number; role: string } | undefined
  if (!user || user.role !== "admin") throw createError({ statusCode: 403, statusMessage: "administrator only" })
  const body = await readBody<{ name?: string }>(event)
  if (!body.name?.trim()) throw createError({ statusCode: 400, statusMessage: "nom d'appareil requis" })
  const token = createApiToken(user.id, body.name.trim())
  return { ok: true, token } // copy it immediately, never shown again
})