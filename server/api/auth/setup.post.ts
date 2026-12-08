import { getDb } from "~~/shared/db"
import { hashPassword, isSetupDone, createSession, setSessionCookie } from "../../utils/auth"

/** Guided setup: creates the first administrator account (once only). */
export default defineEventHandler(async (event) => {
  if (isSetupDone()) throw createError({ statusCode: 403, statusMessage: "setup already completed" })
  const body = await readBody<{ username?: string; password?: string }>(event)
  if (!body.username?.trim() || !body.password || body.password.length < 8) {
    throw createError({ statusCode: 400, statusMessage: "username and password (8 characters min.) required" })
  }
  const db = getDb()
  const r = db
    .prepare("INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'admin')")
    .run(body.username.trim(), hashPassword(body.password))
  const token = createSession(Number(r.lastInsertRowid))
  setSessionCookie(event, token)
  return { ok: true }
})