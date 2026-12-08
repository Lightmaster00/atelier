import { getDb } from "~~/shared/db"
import { hashPassword } from "../../../utils/auth"

/** Création d'un compte (admin) : membre par défaut, admin possible. */
export default defineEventHandler(async (event) => {
  const user = event.context.user as { id: number; role: string } | undefined
  if (!user || user.role !== "admin") throw createError({ statusCode: 403, statusMessage: "réservé à l'administrateur" })
  const body = await readBody<{ username?: string; password?: string; role?: string }>(event)
  if (!body.username?.trim() || !body.password || body.password.length < 8) {
    throw createError({ statusCode: 400, statusMessage: "identifiant et mot de passe (8 caractères min.) requis" })
  }
  const role = body.role === "admin" ? "admin" : "member"
  const db = getDb()
  try {
    const r = db.prepare("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)")
      .run(body.username.trim(), hashPassword(body.password), role)
    return { ok: true, id: Number(r.lastInsertRowid) }
  } catch {
    throw createError({ statusCode: 409, statusMessage: "cet identifiant existe déjà" })
  }
})