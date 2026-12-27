import fr from "../i18n/fr"
import en from "../i18n/en"

export type Locale = "fr" | "en"

const dicts: Record<Locale, Record<string, string>> = { fr, en }

/**
 * Minimal home-grown i18n (no external dependency): flat FR/EN dictionaries,
 * dotted keys, {name} interpolation. The locale is persisted in localStorage;
 * English is the default, French is picked up from the browser on first run.
 */
export function useI18n() {
  const locale = useState<Locale>("atelier-locale", () => "en")

  function t(key: string, params?: Record<string, string | number>): string {
    let s = dicts[locale.value][key] ?? dicts.en[key] ?? key
    if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v))
    // “{n} modèle(s)” reads “1 modèle” or “12 modèles”.
    if (params?.n !== undefined) { const n = Number(String(params.n).replace(/\D/g, "")); s = s.replace(/\(s\)/g, n > 1 || (n === 0 && locale.value === "en") ? "s" : "") }
    return s
  }

  function setLocale(l: Locale) {
    locale.value = l
    try { localStorage.setItem("atelier-locale", l) } catch { /* private browsing */ }
    if (import.meta.client) document.documentElement.lang = l
  }

  /** Called once on mount: saved preference first, then browser language (FR only). */
  function initLocale() {
    let saved: string | null = null
    try { saved = localStorage.getItem("atelier-locale") } catch { /* ignore */ }
    if (saved === "fr" || saved === "en") setLocale(saved)
    else if (/^fr/i.test(navigator.language ?? "")) setLocale("fr")
  }

  /** Completeness values produced by the robot / API (canonical French strings). */
  function tCompleteness(v: string): string {
    if (v === "complet") return t("completeness.complet")
    const m = v.match(/^incomplet (\d+)\/(\d+)$/)
    if (m) return t("completeness.incomplete", { have: m[1], want: m[2] })
    if (v === "probablement incomplet") return t("completeness.probablyIncomplete")
    if (v === "archive") return t("completeness.archive")
    if (v === "vide") return t("completeness.empty")
    return t("completeness.unverified") // « non vérifié » and any unknown default
  }

  /** Model types set by the robot (robot/types.ts). */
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
    return key ? t(key) : v // unknown value: shown as-is (manual entry possible)
  }

  /** « Does it fit » verdicts from shared/geometry.ts (fitInPrinter). */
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
    return dicts[locale.value][key] ?? dicts.en[key] ?? v
  }

  return { t, locale, setLocale, initLocale, tCompleteness, tType, tFit, tResult }
}