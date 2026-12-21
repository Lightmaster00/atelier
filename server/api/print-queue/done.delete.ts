import { getDb } from "~~/shared/db"
import { clearDone } from "~~/shared/print-queue"

/** Clears every done item. */
export default defineEventHandler(() => ({ ok: true, removed: clearDone(getDb()) }))
