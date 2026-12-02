// Fills the app with demo players and one finished night, for testing and the demo video.
// Run with: npm run seed   (this WIPES existing data first)
import { db } from './db.js';
import { hashPassword } from './auth.js';
import { DEFAULT_BONUSES } from './config.js';
import * as model from './model.js';
import { winLines, bonusLines } from './public/payouts.js';

const DEMO_PASSWORD = 'mahjong123';

db.exec('DELETE FROM payouts; DELETE FROM bonus_types; DELETE FROM table_players; DELETE FROM mj_tables; DELETE FROM sessions; DELETE FROM users;');

const people = [
  ['alex', 'Alex'], ['ben', 'Ben'], ['cheryl', 'Cheryl'],
  ['dan', 'Dan'], ['ella', 'Ella'], ['farid', 'Farid'],
];
const hash = hashPassword(DEMO_PASSWORD);
const ids = Object.fromEntries(people.map(([username, displayName]) =>
  [username, model.createUser({ username, displayName, passwordHash: hash })]));

// A finished night last week, so the leaderboard has something in it.
const players = [ids.ben, ids.cheryl, ids.dan, ids.ella];
const tableId = model.createTable({
  hostId: ids.ben, name: 'Last Friday', base: 20, maxTai: 5, shooterPaysAll: true,
  playerIds: players, bonuses: DEFAULT_BONUSES,
});
const t = { players, baseCents: 20, maxTai: 5, shooterPaysAll: true };
model.recordPayout(tableId, 'Cheryl won 3 tai (Dan discarded)', ids.cheryl, winLines({ ...t, winner: ids.cheryl, tai: 3, shooter: ids.dan }));
model.recordPayout(tableId, 'Ella: Animal pair', ids.ella, bonusLines({ players, collector: ids.ella, units: 1, payer: null, baseCents: 20 }));
model.recordPayout(tableId, 'Ben won 2 tai (self-drawn)', ids.ben, winLines({ ...t, winner: ids.ben, tai: 2, shooter: null }));
model.recordPayout(tableId, 'Cheryl won 5 tai (Ben discarded)', ids.cheryl, winLines({ ...t, winner: ids.cheryl, tai: 5, shooter: ids.ben }));
model.closeTable(tableId);

console.log(`Seeded ${people.length} demo players (password: ${DEMO_PASSWORD}) and one finished table.`);
