/**
 * Configuration du robot — tout vient de l'environnement (réglages),
 * aucune donnée propre à Light dans le code (exigence open source).
 */
export const config = {
  /** Racine de la bibliothèque, ex. /data/library/parts */
  libraryPath: process.env.ATELIER_LIBRARY_PATH ?? "",
  /** Dossier d'arrivée surveillé, ex. /data/library/arrivee */
  arriveePath: process.env.ATELIER_ARRIVEE_PATH ?? "",
  /** Base SQLite, vignettes, dictionnaire de licences */
  appdata: process.env.ATELIER_APPDATA ?? "./appdata",
  /** Profondeur (en segments) d'un dossier de modèle depuis la racine.
   *  Défaut 4 : Catégorie / Créateur / Collection / Modèle. */
  modelDepth: Number(process.env.ATELIER_MODEL_DEPTH ?? 4),
  /** Ollama optionnel : détection de licence en dernier recours. */
  ollamaUrl: process.env.ATELIER_OLLAMA_URL ?? "",
  ollamaModel: process.env.ATELIER_OLLAMA_MODEL ?? "qwen2.5:3b",
  /** En dessous de ce score, la suggestion part dans la file « À vérifier ». */
  aiThreshold: Number(process.env.ATELIER_AI_THRESHOLD ?? 0.7),
  /** Garde-fou : nombre de suggestions IA par passage (appel lent). */
  aiMaxPerScan: Number(process.env.ATELIER_AI_MAX_PER_SCAN ?? 50),
}

export function assertConfig() {
  if (!config.libraryPath) {
    console.error("[robot] ATELIER_LIBRARY_PATH non défini — robot inactif.")
    return false
  }
  return true
}