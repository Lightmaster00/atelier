import { assertConfig, config } from "./config"
import { scanLibrary } from "./inventory"
import { scanArrivee } from "./arrivee"

/**
 * Robot entry point: a full pass at startup, then one
 * passage complet chaque nuit (le mtime des dossiers ne suffit pas pour
 * incremental pass — see design doc) + arrival-folder watching.
 * `--once` pour un test unique.
 */

async function runScan() {
  const stats = await scanLibrary()
  console.log(
    `[robot] inventory done: ${stats.models} models, ${stats.files} files in ${(stats.durationMs / 1000).toFixed(1)} s`,
  )
}

function runArrivee() {
  try {
    const n = scanArrivee()
    if (n > 0) console.log(`[robot] arrival: ${n} entr(y/ies) processed`)
  } catch (err) {
    console.error("[robot] arrival:", err)
  }
}

async function main() {
  if (!assertConfig()) process.exit(1)
  console.log(`[robot] library: ${config.libraryPath} (model depth = ${config.modelDepth})`)

  await runScan()
  runArrivee()

  if (process.argv.includes("--once")) {
    process.exit(0)
  }

  // Passage complet chaque nuit.
  const DAY = 24 * 60 * 60 * 1000
  setInterval(() => {
    runScan().catch((err) => console.error("[robot] scan failed:", err))
    runArrivee()
  }, DAY)

  // Watched arrival folder.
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