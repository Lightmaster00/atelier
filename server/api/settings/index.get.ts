import { getDb, getSetting } from "~~/shared/db"

const DEFAULTS: Record<string, string> = {
  kwh_price: "0.25",       // € par kWh (V2 : coût complet)
  resin_margin: "0.2",     // marge supports résine (fraction)
  dry_days: "30",          // au-delà : bobine ouverte « à sécher »
}

/** Réglages globaux (prix du kWh, marge résine, séchage…). */
export default defineEventHandler(() => {
  const db = getDb()
  const out: Record<string, string> = {}
  for (const [key, def] of Object.entries(DEFAULTS)) out[key] = getSetting(db, key, def)
  return out
})

export const SETTINGS_DEFAULTS = DEFAULTS