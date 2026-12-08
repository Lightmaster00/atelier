/**
 * Variants: a model's sub-folders are variants or parts,
 * not separate models. Known names are recognized and turned into
 * onglets de variante.
 */

export interface VariantKind {
  kind: "support" | "echelle" | "contenu" | "autre"
}

const SUPPORT_RE = /^(pre)?supported|unsupported|supports?$/i
const CONTENT_RE = /^(sfw|nsfw|uncut|split|ex ?parts?|extras?)$/i
const SCALE_RANGE_RE = /^(\d+)\s*-\s*(\d+)\s*scale$/i          // « 1-12 Scale »
const FRACTION_SCALE_RE = /^(\d+\s*\/\s*\d+)(?:\s*scale)?$/i    // « 1/6 », « 1/24 scale »

/** Reconnaît le type d'un sous-dossier de variante. Renvoie null si non reconnu. */
export function recognizeVariant(name: string): VariantKind | null {
  if (SUPPORT_RE.test(name)) return { kind: "support" }
  if (CONTENT_RE.test(name)) return { kind: "contenu" }
  if (SCALE_RANGE_RE.test(name) || FRACTION_SCALE_RE.test(name)) return { kind: "echelle" }
  // Any sub-folder is still a variant (“other”).
  return { kind: "autre" }
}

/** Extracts the scale from a variant name, when present. */
export function extractScale(name: string): string | null {
  const range = name.match(SCALE_RANGE_RE)
  if (range) return `1/${range[2]}`
  const frac = name.match(FRACTION_SCALE_RE)
  if (frac) return frac[1].replace(/\s+/g, "")
  return null
}

export const ROOT_VARIANT = "Racine"