import { getUser } from "../utils/auth"

/**
 * Garde-fou API : toute l'API est authentifiée sauf /api/health et /api/auth/*.
 * - lecture (GET) : tout compte connecté ;
 * - écriture « membre » : fiches, impressions, estimation, export, dépôt G-code ;
 * - écriture « admin » : machines, préréglages, réglages, matériaux, rangement, scan, jetons.
 */

// La spec OpenAPI (/_openapi.json) est hors /api/ : publique par défaut.
const PUBLIC_PATHS = ["/api/health", "/api/auth/status", "/api/auth/setup", "/api/auth/login"]

const ADMIN_WRITE_PREFIXES = [
  "/api/printers",
  "/api/presets",
  "/api/settings",
  "/api/spoolman",
  "/api/materials",
  "/api/queue/tidy",
  "/api/scan",
  "/api/auth/token",
]

export default defineEventHandler((event) => {
  const path = event.path.split("?")[0]
  if (!path.startsWith("/api/")) return // pages web : le garde frontend redirige

  if (PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"))) return

  const user = getUser(event)
  if (!user) {
    throw createError({ statusCode: 401, statusMessage: "authentification requise" })
  }

  const method = event.node.req.method ?? "GET"
  if (method !== "GET" && method !== "HEAD") {
    const isAdminPath = ADMIN_WRITE_PREFIXES.some((p) => path.startsWith(p))
    if (isAdminPath && user.role !== "admin") {
      throw createError({ statusCode: 403, statusMessage: "réservé à l'administrateur" })
    }
  }

  // L'utilisateur identifié est disponible aux handlers via event.context.user
  event.context.user = user
})