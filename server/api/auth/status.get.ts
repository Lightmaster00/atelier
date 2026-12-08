import { isSetupDone } from "../../utils/auth"

/** État de l'installation : premier lancement (création du compte admin) ou non. */
export default defineEventHandler(() => ({ configured: isSetupDone() }))