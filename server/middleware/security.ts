import { Socket } from "node:net"

/**
 * The API refuses any unencrypted remote connection (design requirement):
 * the local network — localhost, private IPs, Tailscale/WireGuard-style VPNs —
 * may use HTTP; beyond that, HTTPS is required. To expose the service outside
 * the local network: HTTPS reverse proxy (Nginx Proxy Manager, Traefik, Caddy)
 * or a VPN — see the installation docs.
 */

// Private IPv4 + loopback (+ mapped IPv6 form ::ffff:)
const PRIVATE_V4 = /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/
// CGNAT 100.64.0.0/10: Tailscale range, encrypted by the underlying WireGuard
const CGNAT_V4 = /^(::ffff:)?100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./

export default defineEventHandler((event) => {
  const req = event.node.req

  // Direct HTTPS, or terminated by a reverse proxy that declares it.
  if (req.socket?.encrypted || req.headers["x-forwarded-proto"] === "https") return

  // The server asking itself (the page shown for an error): the request it answers went through here already.
  if (!(req.socket instanceof Socket)) return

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
      "unencrypted remote connection refused — expose the service over HTTPS (reverse proxy) or via VPN (Tailscale, WireGuard)",
  })
})