import { getDb, getSetting } from "~~/shared/db"

const DEFAULTS: Record<string, string> = {
  kwh_price: "0.25",       // € par kWh (V2 : coût complet)
  resin_margin: "0.2",     // resin support margin (fraction)
  dry_days: "30",          // beyond this: opened spool “needs drying”
}

/** Global settings (electricity price, resin margin, drying…). */
export default defineEventHandler(() => {
  const db = getDb()
  const out: Record<string, string> = {}
  for (const [key, def] of Object.entries(DEFAULTS)) out[key] = getSetting(db, key, def)
  return out
})

export const SETTINGS_DEFAULTS = DEFAULTS