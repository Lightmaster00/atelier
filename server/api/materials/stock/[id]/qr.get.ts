import QRCode from "qrcode"
import { getDb } from "~~/shared/db"

/**
 * Étiquette QR d'une bobine ou bouteille : encodé, le scan ouvre sa fiche
 * dans l'appli (page Matériaux, ligne surlignée). Imprimable.
 */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  if (!Number.isFinite(id)) throw createError({ statusCode: 400 })
  const db = getDb()
  const item = db.prepare("SELECT id FROM stock_items WHERE id = ?").get(id)
  if (!item) throw createError({ statusCode: 404, statusMessage: "stock introuvable" })

  const url = `${getRequestURL(event).origin}/materiaux?stock=${id}`
  const png = await QRCode.toBuffer(url, { width: 512, margin: 2, color: { dark: "#000000", light: "#ffffff" } })

  setResponseHeader(event, "content-type", "image/png")
  setResponseHeader(event, "content-disposition", `inline; filename="atelier-bobine-${id}.png"`)
  return png
})