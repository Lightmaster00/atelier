import { constants, setPriority } from "node:os"
import { computeGeometry, prunePreviews } from "./previews"
import { makeCovers, measurePictures, pruneThumbs } from "./thumbs"
import { getDb } from "../shared/db"

/**
 * Dimensions, volumes, previews and pictures, in a program started by the robot:
 * in the background, in short slices, after everything else the machine has to do.
 */
/** Someone opened a page in the last seconds: the disks are for them. */
function visited(): boolean {
  const row = getDb().prepare("SELECT value FROM scan_state WHERE key = 'last_visit'").get() as { value: string } | undefined
  return !!row && Date.now() - Number(row.value) < 20_000
}

async function main() {
  try { setPriority(constants.priority.PRIORITY_LOW) } catch { /* not allowed here: normal priority */ }
  for (;;) {
    try {
      // Which picture stands for each model, then its thumbnail: every page shows them.
      const sizes = await measurePictures(10_000)
      if (sizes.done > 0) console.log(`[robot] pictures: ${sizes.done} measured`)
      const covers = await makeCovers(10_000)
      if (covers.done > 0) console.log(`[robot] pictures: ${covers.done} thumbnail(s) made, ${covers.left} left`)
      const { done, left } = await computeGeometry(covers.left || sizes.more ? 1000 : 60_000, visited)
      if (done > 0) console.log(`[robot] geometry: ${done} mesh(es) read, ${left} left`)
      if (done > 0 && left === 0) { prunePreviews(); pruneThumbs() }
      // Short pause when idle: a model just opened in the browser is served next.
      await new Promise((resolve) => setTimeout(resolve, done > 0 || covers.left || sizes.more ? 200 : 5000))
    } catch (err) {
      console.error("[robot] geometry:", (err as Error).message)
      await new Promise((resolve) => setTimeout(resolve, 60_000))
    }
  }
}

process.on("disconnect", () => process.exit(0)) // never alone: the robot is gone
void main()
