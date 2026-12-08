import { getDb } from "~~/shared/db"
import { hashPassword, isSetupDone, createSession, setSessionCookie } from "../../utils/auth"

/** Installation guidée : crée le premier compte administrateur (une seule fois). */
export default defineEventHandler(async (event) => {
  if (isSetupDone()) throw createError({ statusCode: 403, statusMessage: "installation déjà effectuée" })
  const body = await readBody<{ username?: string; password?: string }>(event)
  if (!body.username?.trim() || !body.password || body.password.length < 8) {
    throw createError({ statusCode: 400, statusMessage: "identifiant et mot de passe (8 caractères min.) requis" })
  }
  const db = getDb()
  const r = db
    .prepare("INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'admin')")
    .run(body.username.trim(), hashPassword(body.password))
  const token = createSession(Number(r.lastInsertRowid))
  setSessionCookie(event, token)
  return { ok: true }
})