import { getUser } from "../../utils/auth"

/** Who am I: the logged-in account (used by the frontend guard). */
export default defineEventHandler((event) => {
  const user = getUser(event)
  if (!user) throw createError({ statusCode: 401, statusMessage: "not logged in" })
  return user
})