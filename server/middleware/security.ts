/**
 * L'API refuse toute connexion distante non chiffrée (exigence de la
 * conception) : le réseau local — localhost, IP privées, VPN type Tailscale
 * ou WireGuard — passe en HTTP ; au-delà, il faut HTTPS. Pour exposer le
 * service hors du réseau local : reverse proxy en HTTPS (Nginx Proxy Manager,
 * Traefik, Caddy) ou VPN — voir la documentation d'installation.
 */

// IPv4 privées + loopback (+ forme IPv6 mappée ::ffff:)
const PRIVATE_V4 = /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/
// CGNAT 100.64.0.0/10 : plage Tailscale, chiffrée par WireGuard sous-jacent
const CGNAT_V4 = /^(::ffff:)?100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./

export default defineEventHandler((event) => {
  const req = event.node.req

  // HTTPS direct, ou terminé par un reverse proxy qui le déclare.
  if (req.socket?.encrypted || req.headers["x-forwarded-proto"] === "https") return

  const remote = req.socket?.remoteAddress ?? ""
  const isLocalNetwork =
    PRIVATE_V4.test(remote) ||
    CGNAT_V4.test(remote) ||
    remote === "::1" ||
    /^f[cd][0-9a-f]{2}:/i.test(remote) // IPv6 unique-local fc00::/7

  if (isLocalNetwork) return

  throw createError({
    statusCode: 403,
    statusMessage:
      "connexion distante non chiffrée refusée — exposez le service en HTTPS (reverse proxy) ou via VPN (Tailscale, WireGuard)",
  })
})