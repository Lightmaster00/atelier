import { dismissTidy } from "../../../../../robot/arrivee"

/** Ignore une proposition de rangement (le fichier reste dans le dossier d'arrivée). */
export default defineEventHandler((event) => {
  const id = Number(getRouterParam(event, "id"))
  if (!Number.isFinite(id)) throw createError({ statusCode: 400 })
  dismissTidy(id)
  return { ok: true }
})