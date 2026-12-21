import { test } from "node:test"
import assert from "node:assert/strict"
import Database from "better-sqlite3"
import { addToQueue, clearDone, ensurePrintQueue, listQueue, NOTE_MAX, QueueError, removeFromQueue, updateQueueItem } from "../shared/print-queue"

function freshDb() {
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE models (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, name TEXT);
    CREATE TABLE variants (id INTEGER PRIMARY KEY, model_id INTEGER NOT NULL, name TEXT NOT NULL);
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL);
    INSERT INTO models (id, path, name) VALUES (1, '/lib/dragon', 'Dragon'), (2, '/lib/benchy', NULL);
    INSERT INTO variants (id, model_id, name) VALUES (10, 1, 'Supporté'), (20, 2, 'Autre');
    INSERT INTO users (id, username) VALUES (7, 'light');
  `)
  ensurePrintQueue(db)
  ensurePrintQueue(db) // idempotent
  return db
}

const code = (fn: () => unknown) => {
  try { fn() } catch (e) { if (e instanceof QueueError) return e.statusCode; throw e }
  return 200
}

test("adds models with their variant, note and author", () => {
  const db = freshDb()
  const id = addToQueue(db, { modelId: 1, variantId: 10, note: "  en rouge  ", userId: 7 })
  const [item] = listQueue(db)
  assert.equal(item.id, id)
  assert.equal(item.model_name, "Dragon")
  assert.equal(item.variant_name, "Supporté")
  assert.equal(item.note, "en rouge")
  assert.equal(item.added_by, "light")
  assert.equal(item.status, "a_imprimer")
})

test("a model without a name still lists, with its path", () => {
  const db = freshDb()
  addToQueue(db, { modelId: 2 })
  assert.equal(listQueue(db)[0].model_path, "/lib/benchy")
})

test("refuses a missing model, another model's variant and a bad note", () => {
  const db = freshDb()
  assert.equal(code(() => addToQueue(db, { modelId: 99 })), 404)
  assert.equal(code(() => addToQueue(db, { modelId: "abc" })), 400)
  assert.equal(code(() => addToQueue(db, { modelId: 1, variantId: 20 })), 400)
  assert.equal(code(() => addToQueue(db, { modelId: 1, note: 42 })), 400)
  assert.equal(code(() => addToQueue(db, { modelId: 1, note: "x".repeat(NOTE_MAX + 1) })), 400)
  assert.equal(listQueue(db).length, 0)
})

test("orders printing, then to print (oldest first), then done", () => {
  const db = freshDb()
  const a = addToQueue(db, { modelId: 1 })
  const b = addToQueue(db, { modelId: 2 })
  const c = addToQueue(db, { modelId: 1 })
  updateQueueItem(db, c, { status: "en_cours" })
  updateQueueItem(db, a, { status: "fait" })
  assert.deepEqual(listQueue(db).map((i) => i.id), [c, b, a])
})

test("changes status and note, refuses unknown status or item", () => {
  const db = freshDb()
  const id = addToQueue(db, { modelId: 1 })
  updateQueueItem(db, id, { status: "en_cours", note: "plateau 2" })
  assert.equal(listQueue(db)[0].status, "en_cours")
  assert.equal(listQueue(db)[0].note, "plateau 2")
  assert.equal(code(() => updateQueueItem(db, id, { status: "imprimé" })), 400)
  assert.equal(code(() => updateQueueItem(db, 999, { status: "fait" })), 404)
})

test("removes one item, and clears the done ones", () => {
  const db = freshDb()
  const a = addToQueue(db, { modelId: 1 })
  const b = addToQueue(db, { modelId: 2 })
  const c = addToQueue(db, { modelId: 1 })
  assert.equal(removeFromQueue(db, a), true)
  assert.equal(removeFromQueue(db, a), false)
  updateQueueItem(db, b, { status: "fait" })
  assert.equal(clearDone(db), 1)
  assert.deepEqual(listQueue(db).map((i) => i.id), [c])
})
