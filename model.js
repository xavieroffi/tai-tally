// Reading and writing the app's data.
import { db, transaction } from './db.js';
import { balances } from './public/payouts.js';

export function memberCount() {
  return db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
}

export function allMembers() {
  return db.prepare('SELECT id, display_name AS name FROM users ORDER BY display_name COLLATE NOCASE').all();
}

export function createUser({ username, displayName, passwordHash }) {
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (username, display_name, password_hash) VALUES (?, ?, ?)')
    .run(username, displayName, passwordHash);
  return Number(lastInsertRowid);
}

export function findUserByUsername(username) {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username);
}

// One table, with its players, bonus rules, money lines and everyone's running total.
export function loadTable(id) {
  const table = db.prepare(`
    SELECT t.*, u.display_name AS host_name
    FROM mj_tables t JOIN users u ON u.id = t.host_id
    WHERE t.id = ?`).get(id);
  if (!table) return null;

  table.players = db.prepare(`
    SELECT u.id, u.display_name AS name
    FROM table_players tp JOIN users u ON u.id = tp.user_id
    WHERE tp.table_id = ? ORDER BY tp.seat`).all(id);
  table.bonuses = db.prepare('SELECT * FROM bonus_types WHERE table_id = ? ORDER BY sort').all(id);
  table.lines = db.prepare(`
    SELECT pl.from_id AS "from", pl.to_id AS "to", pl.cents
    FROM payout_lines pl JOIN payouts p ON p.id = pl.payout_id
    WHERE p.table_id = ?`).all(id);
  table.totals = balances(table.players.map((p) => p.id), table.lines);
  return table;
}

export function listTables(status, limit = 20) {
  const ids = db.prepare('SELECT id FROM mj_tables WHERE status = ? ORDER BY id DESC LIMIT ?').all(status, limit);
  return ids.map(({ id }) => loadTable(id));
}

export function createTable({ hostId, name, base, maxTai, shooterPaysAll, playerIds, bonuses }) {
  return transaction(() => {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO mj_tables (name, host_id, base_cents, max_tai, shooter_pays_all) VALUES (?, ?, ?, ?, ?)')
      .run(name, hostId, base, maxTai, shooterPaysAll ? 1 : 0);
    const id = Number(lastInsertRowid);
    const addSeat = db.prepare('INSERT INTO table_players (table_id, user_id, seat) VALUES (?, ?, ?)');
    playerIds.forEach((userId, seat) => addSeat.run(id, userId, seat));
    saveBonuses(id, bonuses);
    return id;
  });
}

export function updateTable(id, { name, base, maxTai, shooterPaysAll, bonuses }) {
  transaction(() => {
    db.prepare('UPDATE mj_tables SET name = ?, base_cents = ?, max_tai = ?, shooter_pays_all = ? WHERE id = ?')
      .run(name, base, maxTai, shooterPaysAll ? 1 : 0, id);
    saveBonuses(id, bonuses);
  });
}

function saveBonuses(tableId, bonuses) {
  db.prepare('DELETE FROM bonus_types WHERE table_id = ?').run(tableId);
  const insert = db.prepare('INSERT INTO bonus_types (table_id, name, units, one_payer, category, sort) VALUES (?, ?, ?, ?, ?, ?)');
  bonuses.forEach((b, i) => insert.run(tableId, b.name, b.units, b.one_payer ? 1 : 0, b.category || 'other', i));
}

export function closeTable(id) {
  db.prepare("UPDATE mj_tables SET status = 'closed', closed_at = datetime('now') WHERE id = ?").run(id);
}

// Save one payout and the money it moves. A form token can only be used once:
// saving again with the same token returns the first payout with duplicate: true.
// A token that was used for a payout that's since been undone, or by someone else
// or on another table, comes back as { stale: true } and nothing is saved.
export function recordPayout(tableId, label, userId, lines, token = null) {
  return transaction(() => {
    if (token) {
      const used = db.prepare('SELECT * FROM used_tokens WHERE token = ?').get(token);
      if (used) {
        const stillThere = used.table_id === tableId && used.user_id === userId
          && db.prepare('SELECT 1 FROM payouts WHERE id = ?').get(used.payout_id);
        return stillThere ? { id: used.payout_id, duplicate: true } : { stale: true };
      }
    }
    const { lastInsertRowid } = db
      .prepare('INSERT INTO payouts (table_id, label, created_by, form_token) VALUES (?, ?, ?, ?)')
      .run(tableId, label, userId, token);
    const payoutId = Number(lastInsertRowid);
    const insert = db.prepare('INSERT INTO payout_lines (payout_id, from_id, to_id, cents) VALUES (?, ?, ?, ?)');
    for (const l of lines) insert.run(payoutId, l.from, l.to, l.cents);
    if (token) db.prepare('INSERT INTO used_tokens (token, table_id, user_id, payout_id) VALUES (?, ?, ?, ?)').run(token, tableId, userId, payoutId);
    return { id: payoutId, duplicate: false };
  });
}

export function getPayout(tableId, payoutId) {
  const payout = db.prepare('SELECT id, label FROM payouts WHERE id = ? AND table_id = ?').get(payoutId, tableId);
  if (!payout) return null;
  payout.lines = db.prepare('SELECT from_id AS "from", to_id AS "to", cents FROM payout_lines WHERE payout_id = ?').all(payoutId);
  return payout;
}

export function lastPayoutBy(tableId, userId) {
  return db.prepare('SELECT id, label FROM payouts WHERE table_id = ? AND created_by = ? ORDER BY id DESC LIMIT 1')
    .get(tableId, userId);
}

export function deletePayout(payoutId) {
  db.prepare('DELETE FROM payouts WHERE id = ?').run(payoutId);
}

// Undo only if payoutId is still your last entry on this table. Returns true if it was deleted.
export function deleteLastPayoutIf(tableId, userId, payoutId) {
  return transaction(() => {
    const last = lastPayoutBy(tableId, userId);
    if (!last || last.id !== payoutId) return false;
    deletePayout(last.id);
    return true;
  });
}

// Everyone's net winnings across every table they've played.
export function leaderboard() {
  return db.prepare(`
    SELECT u.id, u.display_name AS name,
      (SELECT COUNT(*) FROM table_players tp WHERE tp.user_id = u.id) AS tables,
      COALESCE((SELECT SUM(cents) FROM payout_lines WHERE to_id = u.id), 0)
        - COALESCE((SELECT SUM(cents) FROM payout_lines WHERE from_id = u.id), 0) AS net
    FROM users u
    ORDER BY net DESC, u.display_name COLLATE NOCASE`).all();
}
