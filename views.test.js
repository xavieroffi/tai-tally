import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tablePage } from './views.js';

const evil = '<img src=x onerror=alert(1)>';

function page(myLast) {
  const players = [{ id: 1, name: evil }, { id: 2, name: 'Bea' }, { id: 3, name: 'Cal' }];
  const t = {
    id: 7, name: 'Friday', status: 'open', base_cents: 50, max_tai: 5, shooter_pays_all: 0,
    host_name: evil, players, bonuses: [],
    totals: new Map(players.map((p) => [p.id, 0])),
  };
  return tablePage({ user: players[0], t, isSeated: true, isHost: true, myLast });
}

test('player names are escaped everywhere in the table page', () => {
  const html = page({ label: evil });
  assert.ok(!html.includes('<img'), 'no raw <img tag');
  assert.ok(html.includes('&lt;img'));
});

test('table page has no inline event handlers (the CSP would block them)', () => {
  const html = page({ label: 'Win' });
  assert.ok(!/\sonsubmit=/.test(html));
  assert.ok(html.includes('data-confirm="Undo your last entry?"'));
  assert.ok(html.includes('data-confirm="End the night?'));
});
