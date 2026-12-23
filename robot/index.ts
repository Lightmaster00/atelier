import { assertConfig, config } from "./config"
import { scanLibrary } from "./inventory"
import { computeGeometry, prunePreviews } from "./previews"
import { identifyLoop } from "./identify"
import { scanArrivee } from "./arrivee"

/**
 * Robot entry point: a full pass at startup (with retry — network mounts may
 * appear after container start), then one full pass every night (folder mtimes
 * are not enough for an incremental pass — see design doc) + arrival-folder
 * watching. `--once` for a single test run.
 */

async function runScan() {
  const stats = await scanLibrary()
  console.log(
    `[robot] inventory done: ${stats.models} models, ${stats.files} files, ${stats.missing} newly missing, in ${(stats.durationMs / 1000).toFixed(1)} s`,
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

  // Watched arrival folder — starts even if the library mount is late.
  runArrivee()
  if (config.arriveePath) {
    const interval = Number(process.env.ATELIER_ARRIVEE_INTERVAL ?? 60) * 1000
    setInterval(runArrivee, interval)
    console.log(`[robot] watching ${config.arriveePath} every ${interval / 1000}s`)
  }

  if (process.argv.includes("--once")) {
    await runScan()
    process.exit(0)
  }

  // Initial full pass with retry: on Unraid the shares may mount after the
  // container starts; a failed scan must not kill the robot.
  const RETRY_MS = 5 * 60_000
  for (;;) {
    try {
      await runScan()
      break
    } catch (err) {
      console.error(`[robot] inventory failed: ${(err as Error).message} — retrying in ${RETRY_MS / 60_000} min`)
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
    }
  }

  // Full pass every night.
  const DAY = 24 * 60 * 60 * 1000
  setInterval(() => {
    runScan().catch((err) => console.error("[robot] scan failed:", err))
    runArrivee()
  }, DAY)

  void identifyLoop()
  console.log("[robot] loop running, next full pass in 24 h")

  // Dimensions, volumes, previews and pictures: in the background, in short slices, so a first
  // pass over terabytes of meshes never delays the library itself.
  for (;;) {
    try {
      const { done, left } = await computeGeometry(60_000)
      if (done > 0) console.log(`[robot] geometry: ${done} mesh(es) read, ${left} left`)
      if (done > 0 && left === 0) prunePreviews()
      // Short pause when idle: a model just opened in the browser is served next.
      await new Promise((resolve) => setTimeout(resolve, left > 0 ? 200 : 5000))
    } catch (err) {
      console.error("[robot] geometry:", (err as Error).message)
      await new Promise((resolve) => setTimeout(resolve, 60_000))
    }
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})