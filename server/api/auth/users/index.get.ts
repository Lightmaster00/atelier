import { getDb } from "~~/shared/db"

/** Account list (admin): username, role, creation date. */
export default defineEventHandler(() => {
  return getDb()
    .prepare("SELECT id, username, role, created_at FROM users ORDER BY role, username")
    .all()
})