/**
 * Spoolman export parsers (CSV or JSON) — shared between the API and the tests.
 * Tolerant of nested fields (Spoolman JSON) as well as FR/EN headers (CSV).
 */

export interface ParsedSpool {
  spoolmanId?: string
  material: string
  colorName?: string
  manufacturer?: string
  remaining: number
  pricePaid?: number
  location?: string
}

export function num(v: unknown): number | undefined {
  if (v == null || v === "") return undefined
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."))
  return Number.isFinite(n) ? n : undefined
}

/** Spoolman JSON export (spool array, nested or flat fields). */
export function parseSpoolmanJson(text: string): ParsedSpool[] {
  const data = JSON.parse(text)
  const rows = Array.isArray(data) ? data : Array.isArray(data.spools) ? data.spools : []
  const out: ParsedSpool[] = []
  for (const r of rows as Array<Record<string, any>>) {
    const remaining = num(r.remaining_weight ?? r.remaining ?? r.weight_remaining)
    if (remaining == null) continue
    const filament = r.filament ?? {}
    out.push({
      spoolmanId: r.id != null ? String(r.id) : undefined,
      material: String(filament.name ?? r.material ?? r.name ?? "Inconnu"),
      colorName: filament.color ?? r.color ?? undefined,
      manufacturer: filament.external_spool?.name ?? filament.vendor ?? r.manufacturer ?? undefined,
      remaining,
      pricePaid: num(r.price ?? r.purchase_price),
      location: r.location ?? undefined,
    })
  }
  return out
}

/** CSV: common headers recognized (FR/EN), , or ; separator detected. */
export function parseSpoolmanCsv(text: string): ParsedSpool[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "")
  if (lines.length < 2) return []
  const delim = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ";" : ","
  const header = lines[0].split(delim).map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""))
  const idx = (...names: string[]) => header.findIndex((h) => names.some((n) => h === n || h.includes(n)))
  const iMat = idx("material", "matiere", "matière", "filament", "produit")
  const iColor = idx("color", "couleur")
  const iManu = idx("manufacturer", "fabricant", "brand", "vendor", "marque")
  const iRem = idx("remaining", "restant")
  const iPrice = idx("price", "prix")
  const iLoc = idx("location", "emplacement")
  const iId = idx("spoolman_id", "id spoolman")
  if (iMat < 0 || iRem < 0) return []

  const out: ParsedSpool[] = []
  for (const line of lines.slice(1)) {
    const cells = line.split(delim).map((c) => c.trim().replace(/^"|"$/g, ""))
    const remaining = num(cells[iRem])
    if (remaining == null) continue
    out.push({
      spoolmanId: iId >= 0 && cells[iId] ? cells[iId] : undefined,
      material: cells[iMat] || "Inconnu",
      colorName: iColor >= 0 ? cells[iColor] || undefined : undefined,
      manufacturer: iManu >= 0 ? cells[iManu] || undefined : undefined,
      remaining,
      pricePaid: num(cells[iPrice]),
      location: iLoc >= 0 ? cells[iLoc] || undefined : undefined,
    })
  }
  return out
}

/** Detects the format and parses. */
export function parseSpoolmanFile(text: string, filename = ""): ParsedSpool[] {
  const trimmed = text.trimStart()
  if (/\.json$/i.test(filename) || trimmed.startsWith("[") || trimmed.startsWith("{")) {
    return parseSpoolmanJson(text)
  }
  return parseSpoolmanCsv(text)
}