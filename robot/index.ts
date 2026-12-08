import { assertConfig, config } from "./config"
import { scanLibrary } from "./inventory"

/**
 * Point d'entrée du robot : un passage complet au démarrage, puis un
 * passage complet chaque nuit (le mtime des dossiers ne suffit pas pour
 * l'incrémental — voir conception). `--once` pour un test unique.
 */

async function runOnce() {
  const stats = await scanLibrary()
  console.log(
    `[robot] inventaire terminé : ${stats.models} modèles, ${stats.files} fichiers en ${(stats.durationMs / 1000).toFixed(1)} s`,
  )
}

async function main() {
  if (!assertConfig()) process.exit(1)
  console.log(`[robot] bibliothèque : ${config.libraryPath} (profondeur modèle = ${config.modelDepth})`)

  await runOnce()

  if (process.argv.includes("--once")) {
    process.exit(0)
  }

  // Passage complet chaque nuit.
  const DAY = 24 * 60 * 60 * 1000
  setInterval(() => {
    runOnce().catch((err) => console.error("[robot] échec du scan :", err))
  }, DAY)
  console.log("[robot] boucle en cours, prochain passage complet dans 24 h")
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})