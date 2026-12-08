import { isSetupDone } from "../../utils/auth"

/** Installation state: first launch (admin account creation) or not. */
export default defineEventHandler(() => ({ configured: isSetupDone() }))