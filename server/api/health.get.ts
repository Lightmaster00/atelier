import { version } from "../../package.json"

export default defineEventHandler(() => {
  return { ok: true, name: "atelier", version }
})
