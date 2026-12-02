import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// db.js reads DB_PATH when it is imported, so set it first.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-model-'));
process.env.DB_PATH = path.join(dir, 'test.db');
const model = await import('./model.js');
const { db } = await import('./db.js');

after(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const a = model.createUser({ username: 'a', displayName: 'A', passwordHash: 'x' });
const b = model.createUser({ username: 'b', displayName: 'B', passwordHash: 'x' });
const c = model.createUser({ username: 'c', displayName: 'C', passwordHash: 'x' });
const tableId = model.createTable({
  hostId: a, name: 'Test', base: 20, maxTai: 5, shooterPaysAll: true, playerIds: [a, b, c], bonuses: [],
});
const lines = [{ from: b, to: a, cents: 40 }];
const count = () => db.prepare('SELECT COUNT(*) AS n FROM payouts WHERE table_id = ?').get(tableId).n;

test('the same token saves once and reports the duplicate', () => {
  const before = count();
  const first = model.recordPayout(tableId, 'win', a, lines, 'tok-1');
  const second = model.recordPayout(tableId, 'win', a, lines, 'tok-1');
  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(second.id, first.id);
  assert.equal(count(), before + 1);
});

test('different tokens save two payouts', () => {
  const before = count();
  model.recordPayout(tableId, 'win', a, lines, 'tok-2');
  model.recordPayout(tableId, 'win', a, lines, 'tok-3');
  assert.equal(count(), before + 2);
});

test('no token (like the seed script) always saves', () => {
  const before = count();
  const x = model.recordPayout(tableId, 'win', a, lines, null);
  const y = model.recordPayout(tableId, 'win', a, lines);
  assert.notEqual(x.id, y.id);
  assert.equal(count(), before + 2);
});

test('undo with a stale id deletes nothing, with the current id deletes it', () => {
  const older = model.recordPayout(tableId, 'older', b, lines).id;
  const newest = model.recordPayout(tableId, 'newest', b, lines).id;
  const before = count();
  assert.equal(model.deleteLastPayoutIf(tableId, b, older), false);
  assert.equal(count(), before);
  assert.equal(model.deleteLastPayoutIf(tableId, b, newest), true);
  assert.equal(count(), before - 1);
  // The same undo again (a double tap) now does nothing.
  assert.equal(model.deleteLastPayoutIf(tableId, b, newest), false);
  assert.equal(count(), before - 1);
});

test('a token used on another table or by another user is stale, not an error', () => {
  const other = model.createTable({
    hostId: a, name: 'Other', base: 20, maxTai: 5, shooterPaysAll: true, playerIds: [a, b, c], bonuses: [],
  });
  model.recordPayout(tableId, 'win', a, lines, 'tok-x');
  const before = count();
  assert.equal(model.recordPayout(other, 'win', a, lines, 'tok-x').stale, true);
  assert.equal(model.recordPayout(tableId, 'win', b, lines, 'tok-x').stale, true);
  assert.equal(count(), before);
});

test('a token stays used after its payout is undone', () => {
  const first = model.recordPayout(tableId, 'win', c, lines, 'tok-undo');
  assert.equal(model.deleteLastPayoutIf(tableId, c, first.id), true);
  const before = count();
  assert.equal(model.recordPayout(tableId, 'win', c, lines, 'tok-undo').stale, true);
  assert.equal(count(), before);
});
