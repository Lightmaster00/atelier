import { getDb } from "~~/shared/db"
import { listQueue } from "~~/shared/print-queue"

/** The print queue: printing, then to print, then done. */
export default defineEventHandler(() => listQueue(getDb()))
