/**
 * Configuration du robot — tout vient de l'environnement (réglages),
 * aucune donnée propre à Light dans le code (exigence open source).
 */
export const config = {
  /** Racine de la bibliothèque, ex. /data/library/parts */
  libraryPath: process.env.LIBRARY3D_LIBRARY_PATH ?? "",
  /** Dossier d'arrivée surveillé, ex. /data/library/arrivee */
  arriveePath: process.env.LIBRARY3D_ARRIVEE_PATH ?? "",
  /** Base SQLite, vignettes, dictionnaire de licences */
  appdata: process.env.LIBRARY3D_APPDATA ?? "./appdata",
  /** Profondeur (en segments) d'un dossier de modèle depuis la racine.
   *  Défaut 4 : Catégorie / Créateur / Collection / Modèle. */
  modelDepth: Number(process.env.LIBRARY3D_MODEL_DEPTH ?? 4),
}

export function assertConfig() {
  if (!config.libraryPath) {
    console.error("[robot] LIBRARY3D_LIBRARY_PATH non défini — robot inactif.")
    return false
  }
  return true
}