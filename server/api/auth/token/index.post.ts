import { createApiToken } from "../../../utils/auth"

/** Jeton d'accès par appareil (API tierce, mobile future) — renvoyé en clair une seule fois. */
export default defineEventHandler(async (event) => {
  const user = event.context.user as { id: number; role: string } | undefined
  if (!user || user.role !== "admin") throw createError({ statusCode: 403, statusMessage: "réservé à l'administrateur" })
  const body = await readBody<{ name?: string }>(event)
  if (!body.name?.trim()) throw createError({ statusCode: 400, statusMessage: "nom d'appareil requis" })
  const token = createApiToken(user.id, body.name.trim())
  return { ok: true, token } // à copier immédiatement, jamais revoyable
})