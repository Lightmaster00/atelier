import { config } from "./config"

/**
 * Connecteur Ollama optionnel — dernier recours de la détection de licence,
 * après Info.nfo, les noms entre parenthèses et le dictionnaire auto-construit.
 * Désactivable : sans ATELIER_OLLAMA_URL, l'appli marche sans IA.
 */

export interface AiSuggestion {
  license: string
  score: number // 0..1
}

/** Demande à Ollama une suggestion de licence pour un nom de modèle. */
export async function suggestLicense(name: string): Promise<AiSuggestion | null> {
  if (!config.ollamaUrl) return null
  const prompt =
    `Voici le nom d'un fichier de modèle 3D à imprimer : « ${name} ».\n` +
    `À quelle licence (franchise, anime, jeu, série) ce modèle appartient-il ?\n` +
    `Réponds UNIQUEMENT par un JSON : {"license": "nom de la licence", "score": 0.0 à 1.0}.\n` +
    `Si tu ne reconnais rien ou que ce n'est pas une franchise, mets score 0.`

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