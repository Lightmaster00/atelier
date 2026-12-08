import { scanLibrary } from "../../robot/inventory"

/** Triggers a full inventory pass (the robot also does one every night). */
export default defineEventHandler(async () => {
  const stats = await scanLibrary()
  return { ok: true, ...stats }
})