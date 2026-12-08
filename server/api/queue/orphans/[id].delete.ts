import { rmSync, existsSync } from "node:fs"
import { getDb } from "~~/shared/db"

/**
 * Nettoyage d'un `.meta3d.json` orphelin — sur demande explicite uniquement.
 * On ne supprime que le fichier caché créé par l'appli, jamais un fichier
 * de la bibliothèque.
 */
export default defineEventHandler((event) => {
  const id = Number(getRouterParam(event, "id"))
  const db = getDb()
  const row = db.prepare("SELECT path FROM meta_orphans WHERE id = ?").get(id) as { path: string } | undefined
  if (!row) throw createError({ statusCode: 404 })
  try {
    if (existsSync(row.path)) rmSync(row.path)
  } catch { /* déjà supprimé */ }
  db.prepare("DELETE FROM meta_orphans WHERE id = ?").run(id)
  return { ok: true }
})