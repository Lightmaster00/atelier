import type Database from "better-sqlite3"

/**
 * Print queue: models someone wants to print, with a status.
 * `a_imprimer` (to print) → `en_cours` (printing) → `fait` (done).
 * Done items stay until someone clears them, so the household sees what came out.
 */
export const QUEUE_STATUSES = ["a_imprimer", "en_cours", "fait"] as const
export type QueueStatus = (typeof QUEUE_STATUSES)[number]

export interface QueueItem {
  id: number
  model_id: number
  model_name: string | null
  model_path: string
  variant_id: number | null
  variant_name: string | null
  status: QueueStatus
  note: string | null
  added_by: string | null
  created_at: string
  updated_at: string
}

export const NOTE_MAX = 500

export function ensurePrintQueue(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS print_queue (
      id         INTEGER PRIMARY KEY,
      model_id   INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      variant_id INTEGER REFERENCES variants(id) ON DELETE SET NULL,
      status     TEXT NOT NULL DEFAULT 'a_imprimer' CHECK (status IN ('a_imprimer', 'en_cours', 'fait')),
      note       TEXT,
      added_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_print_queue_status ON print_queue(status);
  `)
}

export class QueueError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message)
  }
}

/** Items in queue order: printing first, then to print (oldest first), then done (newest first). */
export function listQueue(db: Database.Database): QueueItem[] {
  return db
    .prepare(
      `SELECT q.id, q.model_id, m.name AS model_name, m.path AS model_path, q.variant_id, v.name AS variant_name,
              q.status, q.note, u.username AS added_by, q.created_at, q.updated_at
       FROM print_queue q
       JOIN models m ON m.id = q.model_id
       LEFT JOIN variants v ON v.id = q.variant_id
       LEFT JOIN users u ON u.id = q.added_by
       ORDER BY CASE q.status WHEN 'en_cours' THEN 0 WHEN 'a_imprimer' THEN 1 ELSE 2 END,
                CASE WHEN q.status = 'fait' THEN q.updated_at END DESC,
                q.created_at, q.id`,
    )
    .all() as QueueItem[]
}

function cleanNote(note: unknown): string | null {
  if (note == null || note === "") return null
  if (typeof note !== "string") throw new QueueError(400, "note invalide")
  const trimmed = note.trim()
  if (trimmed.length > NOTE_MAX) throw new QueueError(400, `note trop longue (${NOTE_MAX} caractères max)`)
  return trimmed || null
}

export function addToQueue(
  db: Database.Database,
  input: { modelId: unknown; variantId?: unknown; note?: unknown; userId?: number | null },
): number {
  const modelId = Number(input.modelId)
  if (!Number.isInteger(modelId) || modelId <= 0) throw new QueueError(400, "modèle invalide")
  if (!db.prepare("SELECT 1 FROM models WHERE id = ?").get(modelId)) throw new QueueError(404, "modèle introuvable")

  let variantId: number | null = null
  if (input.variantId != null && input.variantId !== "") {
    variantId = Number(input.variantId)
    const ok = Number.isInteger(variantId) && db.prepare("SELECT 1 FROM variants WHERE id = ? AND model_id = ?").get(variantId, modelId)
    if (!ok) throw new QueueError(400, "variante invalide pour ce modèle")
  }

  const note = cleanNote(input.note)
  const r = db
    .prepare("INSERT INTO print_queue (model_id, variant_id, note, added_by) VALUES (?, ?, ?, ?)")
    .run(modelId, variantId, note, input.userId ?? null)
  return Number(r.lastInsertRowid)
}

export function updateQueueItem(db: Database.Database, id: number, patch: { status?: unknown; note?: unknown }) {
  if (!db.prepare("SELECT 1 FROM print_queue WHERE id = ?").get(id)) throw new QueueError(404, "élément introuvable")
  if (patch.status !== undefined) {
    if (!QUEUE_STATUSES.includes(patch.status as QueueStatus)) throw new QueueError(400, "statut invalide")
    db.prepare("UPDATE print_queue SET status = ?, updated_at = datetime('now') WHERE id = ?").run(patch.status, id)
  }
  if (patch.note !== undefined) {
    db.prepare("UPDATE print_queue SET note = ?, updated_at = datetime('now') WHERE id = ?").run(cleanNote(patch.note), id)
  }
}

export function removeFromQueue(db: Database.Database, id: number): boolean {
  return db.prepare("DELETE FROM print_queue WHERE id = ?").run(id).changes > 0
}

/** Removes every done item; returns how many. */
export function clearDone(db: Database.Database): number {
  return db.prepare("DELETE FROM print_queue WHERE status = 'fait'").run().changes
}
