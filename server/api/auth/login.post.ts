import { getDb } from "~~/shared/db"
import { verifyPassword, createSession, setSessionCookie } from "../../utils/auth"

/** Connexion : cookie de session (30 jours). */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ username?: string; password?: string }>(event)
  if (!body.username || !body.password) throw createError({ statusCode: 400, statusMessage: "identifiants requis" })
  const db = getDb()
  const user = db.prepare("SELECT id, username, password_hash FROM users WHERE username = ?").get(body.username.trim()) as
    | { id: number; username: string; password_hash: string }
    | undefined
  if (!user || !verifyPassword(body.password, user.password_hash)) {
    throw createError({ statusCode: 401, statusMessage: "identifiants incorrects" })
  }
  const token = createSession(user.id)
  setSessionCookie(event, token)
  return { ok: true, username: user.username }
})