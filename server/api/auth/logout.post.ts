import { deleteSession } from "../../utils/auth"

/** Déconnexion : supprime la session courante. */
export default defineEventHandler((event) => {
  const cookies = event.node.req.headers.cookie ?? ""
  const match = cookies.match(/(?:^|;\s*)atelier_session=([a-f0-9]+)/)
  if (match) deleteSession(match[1])
  event.node.res.setHeader("set-cookie", "atelier_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0")
  return { ok: true }
})