import { getDb } from "~~/shared/db"

/** Liste des imprimantes avec leurs préréglages. */
export default defineEventHandler(() => {
  const db = getDb()
  const printers = db.prepare("SELECT * FROM printers ORDER BY name").all()
  const presets = db.prepare("SELECT * FROM presets ORDER BY name").all()
  return printers.map((p: Record<string, unknown>) => ({
    ...p,
    presets: presets.filter((pr: { printer_id: number }) => pr.printer_id === p.id),
  }))
})