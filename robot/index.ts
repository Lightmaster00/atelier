import { assertConfig, config } from "./config"
import { scanLibrary } from "./inventory"
import { scanArrivee } from "./arrivee"

/**
 * Point d'entrée du robot : un passage complet au démarrage, puis un
 * passage complet chaque nuit (le mtime des dossiers ne suffit pas pour
 * l'incrémental — voir conception) + surveillance du dossier d'arrivée.
 * `--once` pour un test unique.
 */

async function runScan() {
  const stats = await scanLibrary()
  console.log(
    `[robot] inventaire terminé : ${stats.models} modèles, ${stats.files} fichiers en ${(stats.durationMs / 1000).toFixed(1)} s`,
  )
}

function runArrivee() {
  try {
    const n = scanArrivee()
    if (n > 0) console.log(`[robot] arrivée : ${n} entrée(s) traitée(s)`)
  } catch (err) {
    console.error("[robot] arrivée :", err)
  }
}

async function main() {
  if (!assertConfig()) process.exit(1)
  console.log(`[robot] bibliothèque : ${config.libraryPath} (profondeur modèle = ${config.modelDepth})`)

  await runScan()
  runArrivee()

  if (process.argv.includes("--once")) {
    process.exit(0)
  }

  // Passage complet chaque nuit.
  const DAY = 24 * 60 * 60 * 1000
  setInterval(() => {
    runScan().catch((err) => console.error("[robot] échec du scan :", err))
    runArrivee()
  }, DAY)

  // Dossier d'arrivée surveillé.
  if (config.arriveePath) {
    const interval = Number(process.env.ATELIER_ARRIVEE_INTERVAL ?? 60) * 1000
    setInterval(runArrivee, interval)
    console.log(`[robot] surveillance de ${config.arriveePath} toutes les ${interval / 1000} s`)
  }
  console.log("[robot] boucle en cours, prochain passage complet dans 24 h")
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})