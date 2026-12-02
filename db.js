// The database: one SQLite file (data.db) next to this code, using Node's built-in SQLite.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const db = new DatabaseSync(process.env.DB_PATH || path.join(here, 'data.db'));

db.exec(`
  PRAGMA foreign_keys = ON;

  -- Members of the group (max 10).
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Who is logged in (one row per browser that logged in).
  CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );

  -- A mahjong table for one night: its stakes and payout rules.
  CREATE TABLE IF NOT EXISTS mj_tables (
    id               INTEGER PRIMARY KEY,
    name             TEXT NOT NULL,
    host_id          INTEGER NOT NULL REFERENCES users(id),
    base_cents       INTEGER NOT NULL,
    max_tai          INTEGER NOT NULL,
    shooter_pays_all INTEGER NOT NULL DEFAULT 0,
    status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    created_at       TEXT NOT NULL DEFAULT (datetime('now')),
    closed_at        TEXT
  );

  -- The 3 or 4 people sitting at a table.
  CREATE TABLE IF NOT EXISTS table_players (
    table_id INTEGER NOT NULL REFERENCES mj_tables(id) ON DELETE CASCADE,
    user_id  INTEGER NOT NULL REFERENCES users(id),
    seat     INTEGER NOT NULL,
    PRIMARY KEY (table_id, user_id)
  );

  -- The instant payouts this table plays with (animals, flowers, kongs...).
  CREATE TABLE IF NOT EXISTS bonus_types (
    id        INTEGER PRIMARY KEY,
    table_id  INTEGER NOT NULL REFERENCES mj_tables(id) ON DELETE CASCADE,
    name      TEXT NOT NULL,
    units     INTEGER NOT NULL CHECK (units > 0),
    one_payer INTEGER NOT NULL DEFAULT 0,
    category  TEXT NOT NULL DEFAULT 'other',
    sort      INTEGER NOT NULL
  );

  -- The main record: one payout (a win, a bonus, or a custom amount).
  CREATE TABLE IF NOT EXISTS payouts (
    id         INTEGER PRIMARY KEY,
    table_id   INTEGER NOT NULL REFERENCES mj_tables(id) ON DELETE CASCADE,
    label      TEXT NOT NULL,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    form_token TEXT
  );

  -- Form tokens that have been used, kept even if the payout is undone (so a late retry can't re-save).
  CREATE TABLE IF NOT EXISTS used_tokens (
    token     TEXT PRIMARY KEY,
    table_id  INTEGER NOT NULL,
    user_id   INTEGER NOT NULL,
    payout_id INTEGER NOT NULL
  );

  -- The money each payout moves: who pays whom, and how much.
  CREATE TABLE IF NOT EXISTS payout_lines (
    id        INTEGER PRIMARY KEY,
    payout_id INTEGER NOT NULL REFERENCES payouts(id) ON DELETE CASCADE,
    from_id   INTEGER NOT NULL REFERENCES users(id),
    to_id     INTEGER NOT NULL REFERENCES users(id),
    cents     INTEGER NOT NULL CHECK (cents > 0)
  );
`);

// Older databases were made before payouts had sections: add the column if it's missing.
const bonusColumns = db.prepare('PRAGMA table_info(bonus_types)').all().map((c) => c.name);
if (!bonusColumns.includes('category')) {
  db.exec("ALTER TABLE bonus_types ADD COLUMN category TEXT NOT NULL DEFAULT 'other'");
}

// Older databases have no form_token on payouts (it stops a double tap saving twice).
const payoutColumns = db.prepare('PRAGMA table_info(payouts)').all().map((c) => c.name);
if (!payoutColumns.includes('form_token')) {
  db.exec('ALTER TABLE payouts ADD COLUMN form_token TEXT');
}
// Each form token can be used once (old rows have none, which is fine).
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS payouts_form_token ON payouts(form_token)');

// Run several writes so they either all happen or none do.
export function transaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
