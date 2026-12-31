import { fork } from "node:child_process"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { assertConfig, config } from "./config"
import { scanLibrary } from "./inventory"
import { identifyLoop } from "./identify"
import { correctionsLoop } from "./corrections"
import { choresLoop } from "./chores"
import { dropsLoop, resumeDrops, watchArrivals } from "./drops"
import { finishOrganize, organizeLoop } from "./organize"
import { photosLoop } from "./photos"
import { getDb } from "../shared/db"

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

function runArrivals() {
  try {
    const n = watchArrivals()
    if (n > 0) console.log(`[robot] arrival: ${n} new entr(y/ies)`)
  } catch (err) {
    console.error("[robot] arrival:", err)
  }
}

async function main() {
  if (!assertConfig()) process.exit(1)
  console.log(`[robot] library: ${config.libraryPath} (model depth = ${config.modelDepth})`)

  if (process.argv.includes("--once")) {
    await runScan()
    process.exit(0)
  }

  // Initial full pass with retry: on Unraid the shares may mount after the
  // container starts; a failed scan must not kill the robot.
  const RETRY_MS = 5 * 60_000
  const DAY = 24 * 60 * 60 * 1000
  // A restart does not read the whole library again: with 200,000 files it takes twenty minutes.
  const last = getDb().prepare("SELECT (julianday('now') - julianday(value)) * 86400000 AS age FROM scan_state WHERE key = 'last_full_scan'").get() as { age: number | null } | undefined
  const age = last?.age ?? DAY
  const fresh = age >= 0 && age < DAY - RETRY_MS && existsSync(config.libraryPath)
  if (fresh) finishOrganize()
  while (!fresh) {
    try {
      finishOrganize()
      await runScan()
      break
    } catch (err) {
      console.error(`[robot] inventory failed: ${(err as Error).message} — retrying in ${RETRY_MS / 60_000} min`)
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
    }
  }

  // From here on, folders can move.
  resumeDrops()
  if (config.arriveePath) {
    const interval = Math.max(5, Number(process.env.ATELIER_ARRIVEE_INTERVAL) || 60) * 1000
    runArrivals()
    setInterval(runArrivals, interval)
    console.log(`[robot] watching ${config.arriveePath} every ${interval / 1000}s`)
  }
  void dropsLoop()
  void organizeLoop()
  void correctionsLoop()
  void choresLoop()

  // Then a full pass every day.
  const pass = () => {
    runScan().catch((err) => console.error("[robot] scan failed:", err))
    setTimeout(pass, DAY)
  }
  setTimeout(pass, fresh ? DAY - age : DAY)

  void identifyLoop()
  void photosLoop()
  console.log(`[robot] loop running, next full pass in ${Math.round((fresh ? DAY - age : DAY) / 3_600_000)} h`)

  meshes()
}

/**
 * Meshes are read by a program of their own: a large one keeps a program busy for many
 * seconds, long enough for a page or a photo asked from the internet to be given up.
 */
function meshes() {
  const child = fork(fileURLToPath(new URL("./meshes.ts", import.meta.url)))
  child.on("error", (err) => console.error("[robot] meshes:", err.message))
  child.on("exit", (code) => {
    console.error(`[robot] the reading of the meshes stopped (${code}), starting again in a minute`)
    setTimeout(meshes, 60_000)
  })
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})