import { getUser } from "../../utils/auth"

/** Qui suis-je : compte connecté (utilisé par le garde frontend). */
export default defineEventHandler((event) => {
  const user = getUser(event)
  if (!user) throw createError({ statusCode: 401, statusMessage: "non connecté" })
  return user
})