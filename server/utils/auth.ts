import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto"
import type { H3Event } from "h3"
import { getDb } from "~~/shared/db"

/**
 * Authentification : mots de passe (scrypt), sessions par cookie et
 * per-device access tokens (Bearer). No external dependency.
 */

export interface AuthUser {
  id: number
  username: string
  role: "admin" | "member"
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex")
  const hash = scryptSync(password, salt, 64).toString("hex")
  return `${salt}:${hash}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":")
  if (!salt || !hash) return false
  const candidate = scryptSync(password, salt, 64)
  const expected = Buffer.from(hash, "hex")
  return candidate.length === expected.length && timingSafeEqual(candidate, expected)
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex")
}

/** Creates a session (30 days) and returns the token in clear text. */
export function createSession(userId: number): string {
  const token = randomBytes(32).toString("hex")
  const db = getDb()
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+30 days'))")
    .run(sha256(token), userId)
  return token
}

export function deleteSession(token: string) {
  getDb().prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token))
}

/** Device token (third-party API, future mobile app) — returned in clear text once. */
export function createApiToken(userId: number, name: string): string {
  const token = `atelier_${randomBytes(24).toString("hex")}`
  getDb().prepare("INSERT INTO api_tokens (user_id, name, token_hash) VALUES (?, ?, ?)").run(userId, name, sha256(token))
  return token
}

/** Authenticates the request: session cookie or Bearer. Returns null when unauthenticated. */
export function getUser(event: H3Event): AuthUser | null {
  const db = getDb()

  let token: string | undefined
  const auth = event.node.req.headers.authorization
  if (auth?.startsWith("Bearer ")) token = auth.slice(7)
  if (!token) {
    const cookies = event.node.req.headers.cookie ?? ""
    const match = cookies.match(/(?:^|;\s*)atelier_session=([a-f0-9]+)/)
    if (match) token = match[1]
  }
  if (!token) return null

  const hash = sha256(token)
  const session = db
    .prepare(
      `SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now')`,
    )
    .get(hash) as AuthUser | undefined
  if (session) return session

  const apiToken = db
    .prepare(
      `SELECT u.id, u.username, u.role FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?`,
    )
    .get(hash) as AuthUser | undefined
  return apiToken ?? null
}

/** First launch: no account yet → guided setup creates the administrator. */
export function isSetupDone(): boolean {
  const row = getDb().prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }
  return row.n > 0
}

export function setSessionCookie(event: H3Event, token: string) {
  event.node.res.setHeader(
    "set-cookie",
    `atelier_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 24 * 3600}`,
  )
}