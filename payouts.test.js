import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taiValue, winLines, bonusLines, balances, settleUp, money, stakeLabel } from './public/payouts.js';

const players = [1, 2, 3, 4];
// 50c/$1 stakes, stored as 50
const table = { players, baseCents: 50, maxTai: 5, shooterPaysAll: false };

test('1 tai is the second stake number, each tai doubles, capped at the limit', () => {
  assert.equal(taiValue(50, 1, 5), 100); // 50c/$1: 1 tai = $1
  assert.equal(taiValue(50, 2, 5), 200);
  assert.equal(taiValue(50, 3, 5), 400);
  assert.equal(taiValue(50, 5, 5), 1600);
  assert.equal(taiValue(50, 9, 5), 1600);
  assert.equal(taiValue(20, 1, 5), 40); // 20c/40c: 1 tai = 40c
});

test('self-drawn: everyone pays the shooter amount', () => {
  const lines = winLines({ ...table, winner: 1, tai: 1, shooter: null });
  assert.deepEqual(lines, [
    { from: 2, to: 1, cents: 200 },
    { from: 3, to: 1, cents: 200 },
    { from: 4, to: 1, cents: 200 },
  ]);
});

test('discard, standard at 50c/$1, 1 tai: shooter $2, others $1', () => {
  const lines = winLines({ ...table, winner: 1, tai: 1, shooter: 3 });
  assert.deepEqual(lines, [
    { from: 2, to: 1, cents: 100 },
    { from: 3, to: 1, cents: 200 },
    { from: 4, to: 1, cents: 100 },
  ]);
});

test('discard, shooter pays all at 50c/$1, 1 tai: shooter pays $4', () => {
  const lines = winLines({ ...table, shooterPaysAll: true, winner: 1, tai: 1, shooter: 3 });
  assert.deepEqual(lines, [{ from: 3, to: 1, cents: 400 }]);
});

test('winner cannot also be the shooter', () => {
  assert.throws(() => winLines({ ...table, winner: 1, tai: 1, shooter: 1 }));
});

test('bonus at 50c/$1: 1 unit is $1, from everyone or from one person', () => {
  assert.deepEqual(bonusLines({ players, collector: 2, units: 1, payer: null, baseCents: 50 }).map((l) => l.cents), [100, 100, 100]);
  assert.deepEqual(bonusLines({ players, collector: 2, units: 2, payer: null, baseCents: 50 }).map((l) => l.cents), [200, 200, 200]);
  assert.deepEqual(bonusLines({ players, collector: 2, units: 1, payer: 4, baseCents: 50 }), [{ from: 4, to: 2, cents: 100 }]);
});

test('balances always add up to zero and settle-up clears them', () => {
  const lines = [
    ...winLines({ ...table, winner: 1, tai: 3, shooter: 2 }),
    ...winLines({ ...table, winner: 4, tai: 2, shooter: null }),
    ...bonusLines({ players, collector: 3, units: 1, payer: null, baseCents: 50 }),
  ];
  const totals = balances(players, lines);
  assert.equal([...totals.values()].reduce((a, b) => a + b, 0), 0);

  const payments = settleUp(totals);
  assert.ok(payments.length <= players.length - 1);
  const after = balances(players, payments.map(({ from, to, cents }) => ({ from: to, to: from, cents })));
  for (const p of players) assert.equal(totals.get(p) + after.get(p), 0);
});

test('money formatting', () => {
  assert.equal(money(120), '$1.20');
  assert.equal(money(-45, { sign: true }), '−$0.45');
  assert.equal(stakeLabel(20), '20c/40c');
  assert.equal(stakeLabel(50), '50c/$1');
});
