import { getDb } from "~~/shared/db"
import { countStates } from "~~/shared/library"

/** Complete, without a photo, to finish: how many of each among the models matching the filters. */
export default defineEventHandler((event) => countStates(getDb(), getQuery(event)))
