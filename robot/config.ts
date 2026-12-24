import path from "node:path"

/**
 * Robot configuration — everything comes from the environment (settings),
 * no user-specific data in the code (open-source requirement).
 */
export const config = {
  /** Library root, e.g. /data/library/parts */
  libraryPath: process.env.ATELIER_LIBRARY_PATH ?? "",
  /** Watched arrival folder, e.g. /data/library/arrivee */
  arriveePath: process.env.ATELIER_ARRIVEE_PATH ?? "",
  /** Files being added: hidden folder of the library, so that filing them is a simple rename. */
  depotPath: process.env.ATELIER_LIBRARY_PATH ? path.join(path.resolve(process.env.ATELIER_LIBRARY_PATH), ".depot") : "",
  /** Models set aside until the identification robot knows them. Default: “a-identifier” next to the library. */
  identifyPath: process.env.ATELIER_IDENTIFY_PATH ?? (process.env.ATELIER_LIBRARY_PATH ? path.join(path.dirname(path.resolve(process.env.ATELIER_LIBRARY_PATH)), "a-identifier") : ""),
  /** SQLite database, thumbnails, license dictionary */
  appdata: process.env.ATELIER_APPDATA ?? "./appdata",
  /** Depth (in segments) of a model folder from the root.
   *  Default 4: Category / Creator / Collection / Model. */
  modelDepth: Number(process.env.ATELIER_MODEL_DEPTH ?? 4),
  /** Meaning of each folder level, e.g. category/license/creator/collection/model.
   *  Empty: derived from modelDepth. Folders holding a model.json are always models. */
  layout: process.env.ATELIER_LAYOUT ?? "",
  /** Light 3D previews and pictures (assembled view, cards without photo). "off" saves disk space. */
  previews: (process.env.ATELIER_PREVIEWS ?? "on") !== "off",
  /** Optional Ollama: license detection as a last resort. */
  ollamaUrl: process.env.ATELIER_OLLAMA_URL ?? "",
  ollamaModel: process.env.ATELIER_OLLAMA_MODEL ?? "qwen2.5:3b",
  /** Below this score, the suggestion goes to the “To verify” queue. */
  aiThreshold: Number(process.env.ATELIER_AI_THRESHOLD ?? 0.7),
  /** Guard: number of AI suggestions per pass (slow calls). */
  aiMaxPerScan: Number(process.env.ATELIER_AI_MAX_PER_SCAN ?? 50),
}

export function assertConfig() {
  if (!config.libraryPath) {
    console.error("[robot] ATELIER_LIBRARY_PATH not set — robot inactive.")
    return false
  }
  return true
}