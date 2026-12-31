import Database from "better-sqlite3"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { ensurePrintQueue } from "./print-queue"
import { ensureLibrary } from "./library"
import { ensureChores } from "./chores"

/**
 * SQLite database in appdata — an index rebuildable from the
 * library `.meta3d.json` files (see design doc, Robot section).
 * Recherche plein texte FTS5 avec tokenizer trigramme : indispensable
 * pour le japonais / CJK (unicode61 ne les segmente pas).
 */

let db: Database.Database | null = null

export function getDb(): Database.Database {
  if (!db) {
    const appdata = process.env.ATELIER_APPDATA ?? "./appdata"
    mkdirSync(appdata, { recursive: true })
    db = new Database(path.join(appdata, "atelier.sqlite"))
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
      completeness  TEXT DEFAULT 'non vérifié',
      manual_status TEXT,             -- 'verifie_complet' | 'imprime_avec_succes' (prime sur l'auto)
      verify_state  TEXT DEFAULT 'ok',-- 'a_verifier' when a license was suggested below the threshold
      updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS variants (
      id        INTEGER PRIMARY KEY,
      model_id  INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      name      TEXT NOT NULL,
      kind      TEXT                  -- 'support' | 'echelle' | 'contenu' | 'autre'
    );

    CREATE TABLE IF NOT EXISTS model_files (
      id         INTEGER PRIMARY KEY,
      model_id   INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      variant_id INTEGER REFERENCES variants(id) ON DELETE SET NULL,
      rel_path   TEXT NOT NULL,
      ext        TEXT,
      size       INTEGER,
      is_image   INTEGER DEFAULT 0,
      bbox_json  TEXT,                -- {min:[x,y,z], max:[...]} en mm
      volume_mm3 REAL                 -- volume du maillage (STL)
    );
    CREATE INDEX IF NOT EXISTS idx_model_files_model ON model_files(model_id);

    -- FTS5 trigramme : recherche sous-chaîne, compatible japonais / CJK.
    CREATE VIRTUAL TABLE IF NOT EXISTS models_fts USING fts5(
      model_id UNINDEXED, title, license, character_name, tokenize = 'trigram'
    );

    CREATE TABLE IF NOT EXISTS printers (
      id         INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      technology TEXT NOT NULL,       -- 'fdm' | 'resine'
      volume_x   REAL NOT NULL,
      volume_y   REAL NOT NULL,
      volume_z   REAL NOT NULL,
      slicer     TEXT,
      notes      TEXT
    );

    CREATE TABLE IF NOT EXISTS presets (
      id          INTEGER PRIMARY KEY,
      printer_id  INTEGER NOT NULL REFERENCES printers(id) ON DELETE CASCADE,
      name        TEXT NOT NULL,
      settings_json TEXT              -- {layerHeight, supports, infill, exposureMs, secPerLayer...}
    );

    CREATE TABLE IF NOT EXISTS manufacturers (
      id          INTEGER PRIMARY KEY,
      name        TEXT NOT NULL UNIQUE,
      website     TEXT,
      spool_tare_g REAL               -- usual empty weight of a spool
    );

    CREATE TABLE IF NOT EXISTS products (
      id             INTEGER PRIMARY KEY,
      manufacturer_id INTEGER REFERENCES manufacturers(id) ON DELETE SET NULL,
      technology     TEXT NOT NULL,   -- 'filament' | 'resine'
      material       TEXT NOT NULL,   -- PLA, PETG... / ABS-like, water-washable...
      subtype        TEXT,
      color_name     TEXT,
      color_hex      TEXT,
      price_ref      REAL,            -- reference price (EUR)
      diameter_mm    REAL,            -- filament
      density        REAL,            -- g/cm³ (filament)
      net_weight_g   REAL,            -- filament
      net_volume_ml  REAL,            -- resin
      exposure_ms    INTEGER          -- resin: recommended exposure
    );

    CREATE TABLE IF NOT EXISTS stock_items (
      id          INTEGER PRIMARY KEY,
      product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      remaining   REAL NOT NULL,      -- g (filament) or ml (resin)
      price_paid  REAL,
      bought_at   TEXT,
      opened_at   TEXT,
      location    TEXT,
      lot         TEXT,
      archived    INTEGER DEFAULT 0,
      spoolman_id TEXT                -- kept for duplicate-free re-import
    );

    CREATE TABLE IF NOT EXISTS prints (
      id           INTEGER PRIMARY KEY,
      model_id     INTEGER REFERENCES models(id) ON DELETE SET NULL,
      variant_id   INTEGER REFERENCES variants(id) ON DELETE SET NULL,
      printer_id   INTEGER REFERENCES printers(id) ON DELETE SET NULL,
      preset_id    INTEGER REFERENCES presets(id) ON DELETE SET NULL,
      stock_item_id INTEGER REFERENCES stock_items(id) ON DELETE SET NULL,
      pieces_json  TEXT,              -- [{fileId, relPath}]
      est_time_min REAL,
      est_amount   REAL,              -- estimated g or ml
      cost         REAL,
      result       TEXT,              -- 'reussi' | 'rate' | 'a_refaire'
      cause        TEXT,
      notes        TEXT,
      photo_path   TEXT,
      created_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sliced_files (
      id         INTEGER PRIMARY KEY,
      model_id   INTEGER REFERENCES models(id) ON DELETE SET NULL,
      path       TEXT NOT NULL,
      ext        TEXT,
      time_min   REAL,                -- read from the header when available
      est_amount REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tidy_queue (
      id            INTEGER PRIMARY KEY,
      source_path   TEXT NOT NULL UNIQUE,
      extracted_to  TEXT,
      proposed_json TEXT,             -- {category, creator, collection, name}
      confidence    TEXT DEFAULT 'basse', -- 'haute' | 'basse'
      status        TEXT DEFAULT 'en_attente', -- en_attente | range | ignore
      note          TEXT,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scan_state (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)

  // Accounts: administrators and members; per-device access tokens.
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,   -- scrypt : salt:hex
      role          TEXT NOT NULL DEFAULT 'member', -- 'admin' | 'member'
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_tokens (
      id         INTEGER PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)

  ensurePrintQueue(db)

  // Duplicates: SHA-256 fingerprint of incoming files (never of the library).
  try {
    db.exec("ALTER TABLE tidy_queue ADD COLUMN file_hashes_json TEXT")
  } catch { /* already present */ }

  // Orphan .meta3d.json (folder moved/deleted) — cleanup only on explicit request.
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta_orphans (
      id          INTEGER PRIMARY KEY,
      path        TEXT NOT NULL UNIQUE,
      detected_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)

  // Column added later (AI suggestion below the threshold).
  try {
    db.exec("ALTER TABLE models ADD COLUMN verify_suggestion TEXT")
  } catch { /* already present */ }

  ensureLibrary(db)
  ensureChores(db)
}

/** Key/value setting with a default. */
export function getSetting(db: Database.Database, key: string, fallback = ""): string {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined
  return row?.value ?? fallback
}

/** How a robot works: chosen in the interface, else in the environment (ATELIER_IDENTIFY, ATELIER_ORGANIZE), else off. */
export function getMode(db: Database.Database, robot: "identify" | "organize"): "off" | "propose" | "auto" {
  const mode = getSetting(db, `${robot}_mode`) || process.env[`ATELIER_${robot.toUpperCase()}`] || "off"
  return mode === "auto" || (mode === "propose" && robot === "identify") ? mode : "off"
}

export function setSetting(db: Database.Database, key: string, value: string) {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, value)
}