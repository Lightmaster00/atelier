import { config } from "./config"

/**
 * Optional Ollama connector — last resort of license detection,
 * after Info.nfo, parenthesized names and the self-built dictionary.
 * Disableable: without ATELIER_OLLAMA_URL, the app runs without AI.
 */

export interface AiSuggestion {
  license: string
  score: number // 0..1
}

/** Asks Ollama for a license suggestion for a model name. */
export async function suggestLicense(name: string): Promise<AiSuggestion | null> {
  if (!config.ollamaUrl) return null
  const prompt =
    `Here is the name of a 3D model file to print: “${name}”.\n` +
    `Which license (franchise, anime, game, TV series) does this model belong to?\n` +
    `Answer with JSON ONLY: {"license": "license name", "score": 0.0 to 1.0}.\n` +
    `If you recognize nothing or it is not a franchise, set score 0.`

  try {
    const res = await fetch(`${config.ollamaUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: config.ollamaModel, prompt, stream: false }),
      signal: AbortSignal.timeout(60_000),
    })
    if (!res.ok) return null
    const data = (await res.json()) as { response?: string }
    const match = (data.response ?? "").match(/\{[\s\S]*\}/)
    if (!match) return null
    const parsed = JSON.parse(match[0]) as { license?: unknown; score?: unknown }
    if (typeof parsed.license !== "string" || typeof parsed.score !== "number") return null
    const license = parsed.license.trim()
    if (!license) return null
    return { license, score: Math.max(0, Math.min(1, parsed.score)) }
  } catch {
    return null // Ollama absent ou lent : on ne bloque jamais le scan
  }
}