import { existsSync } from "node:fs"
import { assertConfig, config } from "./config"
import { scanLibrary } from "./inventory"
import { computeGeometry, prunePreviews } from "./previews"
import { identifyLoop } from "./identify"
import { correctionsLoop } from "./corrections"
import { choresLoop } from "./chores"
import { dropsLoop, resumeDrops, watchArrivals } from "./drops"
import { finishOrganize, organizeLoop } from "./organize"
import { photosLoop } from "./photos"
import { makeCovers, pruneThumbs } from "./thumbs"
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

/** Someone opened a page in the last seconds: the disks are for them. */
function visited(): boolean {
  const row = getDb().prepare("SELECT value FROM scan_state WHERE key = 'last_visit'").get() as { value: string } | undefined
  return !!row && Date.now() - Number(row.value) < 20_000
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

  // Dimensions, volumes, previews and pictures: in the background, in short slices, so a first
  // pass over terabytes of meshes never delays the library itself.
  for (;;) {
    try {
      // Covers first: every page shows them.
      const covers = await makeCovers(10_000)
      if (covers.done > 0) console.log(`[robot] pictures: ${covers.done} thumbnail(s) made, ${covers.left} left`)
      const { done, left } = await computeGeometry(covers.left ? 1000 : 60_000, visited)
      if (done > 0) console.log(`[robot] geometry: ${done} mesh(es) read, ${left} left`)
      if (done > 0 && left === 0) { prunePreviews(); pruneThumbs() }
      // Short pause when idle: a model just opened in the browser is served next.
      await new Promise((resolve) => setTimeout(resolve, done > 0 || covers.left ? 200 : 5000))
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