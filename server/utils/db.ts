import Database from "better-sqlite3"
import { mkdirSync } from "node:fs"
import path from "node:path"

/**
 * Base SQLite dans appdata — index reconstructible à partir des
 * `.meta3d.json` de la bibliothèque (voir conception, section Robot).
 * Recherche plein texte FTS5 avec tokenizer trigramme : indispensable
 * pour le japonais / CJK (unicode61 ne les segmente pas).
 */

let db: Database.Database | null = null

export function getDb(): Database.Database {
  if (!db) {
    const appdata = process.env.LIBRARY3D_APPDATA ?? "./appdata"
    mkdirSync(appdata, { recursive: true })
    db = new Database(path.join(appdata, "library3d.sqlite"))
    db.pragma("journal_mode = WAL")
    migrate(db)
  }
  return db
}

function migrate(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS models (
      id            INTEGER PRIMARY KEY,
      path          TEXT NOT NULL UNIQUE,
      category      TEXT,
      creator       TEXT,
      collection    TEXT,
      name          TEXT,
      license       TEXT,
      character_name TEXT,
      type          TEXT,
      completeness  TEXT DEFAULT 'unverified',
      manual_status TEXT,
      updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS model_files (
      id       INTEGER PRIMARY KEY,
      model_id INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      rel_path TEXT NOT NULL,
      ext      TEXT,
      size     INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_model_files_model ON model_files(model_id);

    -- FTS5 trigramme : recherche sous-chaîne, compatible japonais / CJK.
    CREATE VIRTUAL TABLE IF NOT EXISTS models_fts USING fts5(
      model_id UNINDEXED,
      title,
      license,
      character_name,
      tokenize = 'trigram'
    );

    CREATE TABLE IF NOT EXISTS scan_state (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
}