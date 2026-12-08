import { getDb } from "~~/shared/db"
import { writeMetaLocked, readMeta } from "../../../../robot/meta"

/**
 * Résout la file « À vérifier » (suggestion IA sous le seuil) :
 * - accept : la licence suggérée est verrouillée comme vraie ;
 * - dismiss : on écarte la suggestion, le modèle reste sans licence.
 */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  const body = await readBody<{ action: "accept" | "dismiss"; license?: string }>(event)
  if (!["accept", "dismiss"].includes(body.action)) throw createError({ statusCode: 400 })

  const db = getDb()
  const model = db.prepare("SELECT path, verify_suggestion FROM models WHERE id = ?").get(id) as
    | { path: string; verify_suggestion: string | null }
    | undefined
  if (!model) throw createError({ statusCode: 404, statusMessage: "modèle introuvable" })

  if (body.action === "accept") {
    // Licence fournie à la main, ou suggestion IA nettoyée du « (xx %) ».
    const license = body.license?.trim() || model.verify_suggestion?.replace(/\s*\(\d+\s*%\)$/, "").trim()
    if (!license) throw createError({ statusCode: 400, statusMessage: "aucune licence à accepter" })
    writeMetaLocked(model.path, { license })
    db.prepare("UPDATE models SET license = ?, verify_state = 'ok', verify_suggestion = NULL WHERE id = ?").run(license, id)

    // Rafraîchit la recherche plein texte.
    const row = db.prepare("SELECT name, character_name FROM models WHERE id = ?").get(id) as { name: string; character_name: string | null }
    db.prepare("DELETE FROM models_fts WHERE model_id = ?").run(id)
    db.prepare("INSERT INTO models_fts (model_id, title, license, character_name) VALUES (?, ?, ?, ?)")
      .run(id, row.name, license, row.character_name ?? "")
    return { ok: true, license }
  }

  // dismiss : on écarte la suggestion ; le champ meta est conservé pour mémoire.
  db.prepare("UPDATE models SET verify_state = 'ok', verify_suggestion = NULL WHERE id = ?").run(id)
  void readMeta(model.path)
  return { ok: true, dismissed: true }
})