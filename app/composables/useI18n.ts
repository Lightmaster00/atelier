import fr from "../i18n/fr"
import en from "../i18n/en"

export type Locale = "fr" | "en"

const dicts: Record<Locale, Record<string, string>> = { fr, en }

/**
 * i18n minimal maison (pas de dépendance externe) : dictionnaires FR/EN plats,
 * clés à points, interpolation {nom}. Langue persistée dans localStorage ;
 * détection du navigateur au premier lancement (anglais → EN, sinon FR).
 */
export function useI18n() {
  const locale = useState<Locale>("atelier-locale", () => "fr")

  function t(key: string, params?: Record<string, string | number>): string {
    let s = dicts[locale.value][key] ?? dicts.fr[key] ?? key
    if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v))
    return s
  }

  function setLocale(l: Locale) {
    locale.value = l
    try { localStorage.setItem("atelier-locale", l) } catch { /* navigation privée */ }
    if (import.meta.client) document.documentElement.lang = l
  }

  /** Appelé une fois au montage : préférence enregistrée, sinon langue du navigateur. */
  function initLocale() {
    let saved: string | null = null
    try { saved = localStorage.getItem("atelier-locale") } catch { /* ignore */ }
    if (saved === "fr" || saved === "en") setLocale(saved)
    else if (/^en/i.test(navigator.language ?? "")) setLocale("en")
  }

  /** Valeurs d'énumération renvoyées par le robot/l'API (stockées en français). */
  function tCompleteness(v: string): string {
    if (v === "complet") return t("completeness.complet")
    const m = v.match(/^incomplet (\d+)\/(\d+)$/)
    if (m) return t("completeness.incomplete", { have: m[1], want: m[2] })
    if (v === "probablement incomplet") return t("completeness.probablyIncomplete")
    if (v === "archive") return t("completeness.archive")
    if (v === "vide") return t("completeness.empty")
    return t("completeness.unverified") // « non vérifié » et tout défaut inconnu
  }

  /** Types de modèle posés par le robot (robot/types.ts). */
  const TYPE_KEYS: Record<string, string> = {
    "Miniature JDR": "type.miniatureJdr",
    Buste: "type.buste",
    Chibi: "type.chibi",
    Diorama: "type.diorama",
    "Tableau 3D": "type.tableau3d",
    Déco: "type.deco",
    "Pièce fonctionnelle": "type.fonctionnelle",
    Figurine: "type.figurine",
  }

  function tType(v: string): string {
    const key = TYPE_KEYS[v]
    return key ? t(key) : v // valeur inconnue : affichée telle quelle (saisie manuelle possible)
  }

  /** Verdicts « ça rentre » de shared/geometry.ts (fitInPrinter). */
  const FIT_KEYS: Record<string, string> = {
    rentre: "fit.rentre",
    "rentre en tournant": "fit.rotate",
    "ne rentre pas": "fit.nofit",
  }

  function tFit(v: string): string {
    const key = FIT_KEYS[v]
    return key ? t(key) : v
  }

  function tResult(v: string): string {
    const key = `result.${v}`
    return dicts[locale.value][key] ?? dicts.fr[key] ?? v
  }

  function tConfidence(v: string): string {
    const key = `confidence.${v}`
    return dicts[locale.value][key] ?? dicts.fr[key] ?? v
  }

  return { t, locale, setLocale, initLocale, tCompleteness, tType, tFit, tResult, tConfidence }
}