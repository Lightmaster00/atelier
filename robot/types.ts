/**
 * Type de modèle d'après la catégorie (dossier de niveau 1) et des mots-clés
 * dans le nom. Listes en données, pas en code métier figé.
 */

const TYPE_RULES: Array<{ type: string; keywords: RegExp }> = [
  { type: "Miniature JDR", keywords: /miniature|wargame|d20|rpg|jdr|warhammer|dnd/i },
  { type: "Buste", keywords: /bust(e)?\b/i },
  { type: "Chibi", keywords: /chibi/i },
  { type: "Diorama", keywords: /diorama|base scene|display base/i },
  { type: "Tableau 3D", keywords: /wall art|tableau|wall panel|lamelle/i },
  { type: "Déco", keywords: /déco|deco|decor|home ?decor|vase|lamp|cookie|holder|stand/i },
  { type: "Pièce fonctionnelle", keywords: /functional|fonctionnel|bracket|crochet|hook|hinge|charnière|charniere|gear|engrenage|mount|pat[èe]re|adapt(er|or|ateur)|clip\b/i },
  { type: "Figurine", keywords: /figurine|figure|statue|action figure/i },
]

const CATEGORY_HINTS: Record<string, string> = {
  miniature: "Miniature JDR",
  buste: "Buste",
  bust: "Buste",
  chibi: "Chibi",
  diorama: "Diorama",
  figurine: "Figurine",
  figure: "Figurine",
  deco: "Déco",
  décor: "Déco",
  decoration: "Déco",
}

/** Classe un modèle : catégorie d'abord, puis mots-clés du nom. */
export function classifyType(category: string, name: string): string {
  const catLower = category.toLowerCase()
  for (const [hint, type] of Object.entries(CATEGORY_HINTS)) {
    if (catLower.includes(hint)) return type
  }
  for (const rule of TYPE_RULES) {
    if (rule.keywords.test(name)) return rule.type
  }
  return "Figurine" // défaut : la bibliothèque est dominée par des figurines
}