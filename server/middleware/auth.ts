import { getDb } from "~~/shared/db"
import { getUser } from "../utils/auth"

/**
 * API guard: the whole API is authenticated except /api/health and /api/auth/*.
 * - reads (GET): any logged-in account;
 * - “member” writes: model pages, prints, estimation, export, G-code upload;
 * - “admin” writes: printers, presets, settings, materials, tidying, scan, tokens.
 */

// The OpenAPI spec (/_openapi.json) lives outside /api/: public by default.
const PUBLIC_PATHS = ["/api/health", "/api/auth/status", "/api/auth/setup", "/api/auth/login"]

const ADMIN_WRITE_PREFIXES = [
  "/api/printers",
  "/api/presets",
  "/api/settings",
  "/api/spoolman",
  "/api/materials",
  "/api/drops",
  "/api/organize",
  "/api/identify",
  "/api/scan",
  "/api/cleanup/chore",
  "/api/models/move",
  "/api/auth/token",
]

let noted = 0
/** The robot leaves the disks alone while someone is looking. */
function noteVisit() {
  if (Date.now() - noted < 5000) return
  noted = Date.now()
  getDb().prepare("INSERT INTO scan_state (key, value) VALUES ('last_visit', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(noted))
}

export default defineEventHandler((event) => {
  const path = event.path.split("?")[0]
  if (!path.startsWith("/api/")) return // web pages: the frontend guard redirects

  if (PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"))) return

  const user = getUser(event)
  if (!user) {
    throw createError({ statusCode: 401, statusMessage: "authentication required" })
  }

  const method = event.node.req.method ?? "GET"
  if (method !== "GET" && method !== "HEAD") {
    const isAdminPath = ADMIN_WRITE_PREFIXES.some((p) => path.startsWith(p))
    if (isAdminPath && user.role !== "admin") {
      throw createError({ statusCode: 403, statusMessage: "administrator only" })
    }
  }

  // The authenticated user is available to handlers via event.context.user
  event.context.user = user
  noteVisit()
})