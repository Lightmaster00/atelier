import { getDb } from "~~/shared/db"

/** Liste des comptes (admin) : identifiant, rôle, date de création. */
export default defineEventHandler(() => {
  return getDb()
    .prepare("SELECT id, username, role, created_at FROM users ORDER BY role, username")
    .all()
})