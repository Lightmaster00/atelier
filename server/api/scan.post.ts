import { scanLibrary } from "../../robot/inventory"

/** Déclenche un passage complet d'inventaire (le robot le fait aussi chaque nuit). */
export default defineEventHandler(async () => {
  const stats = await scanLibrary()
  return { ok: true, ...stats }
})