// Tai Tally: the web server. Each route below is one page or one button.
import express from 'express';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GROUP_CODE, MAX_MEMBERS, PORT, STAKES, MAX_TAI_OPTIONS, DEFAULT_BONUSES, CATEGORIES } from './config.js';
import { hashPassword, verifyPassword, startSession, endSession, loadUser, requireLogin } from './auth.js';
import * as model from './model.js';
import * as views from './views.js';
import { winLines, bonusLines, money } from './public/payouts.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(here, 'public')));
app.use(loadUser);

// ---------- Joining and logging in ----------

app.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  res.send(views.loginPage({ err: req.query.err }));
});

app.post('/login', (req, res) => {
  const user = model.findUserByUsername(String(req.body.username || '').trim());
  if (!user || !verifyPassword(String(req.body.password || ''), user.password_hash)) {
    return res.redirect('/login?err=login');
  }
  startSession(res, user.id);
  res.redirect('/');
});

app.get('/register', (req, res) => {
  if (req.user) return res.redirect('/');
  res.send(views.registerPage({ err: req.query.err, memberCount: model.memberCount(), maxMembers: MAX_MEMBERS }));
});

app.post('/register', (req, res) => {
  const displayName = String(req.body.display_name || '').trim().slice(0, 30);
  const username = String(req.body.username || '').trim().slice(0, 30);
  const password = String(req.body.password || '');
  const code = String(req.body.code || '').trim();

  if (!displayName || !username) return res.redirect('/register?err=missing');
  if (code.toUpperCase() !== GROUP_CODE.toUpperCase()) return res.redirect('/register?err=code');
  if (model.memberCount() >= MAX_MEMBERS) return res.redirect('/register?err=full');
  if (password.length < 6) return res.redirect('/register?err=short');
  if (model.findUserByUsername(username)) return res.redirect('/register?err=taken');

  const id = model.createUser({ username, displayName, passwordHash: hashPassword(password) });
  startSession(res, id);
  res.redirect('/');
});

app.post('/logout', (req, res) => {
  endSession(req, res);
  res.redirect('/login');
});

// Everything below needs you to be logged in: only group members can see anything.
app.use(requireLogin);

// ---------- Home ----------

app.get('/', (req, res) => {
  res.send(views.homePage({
    user: req.user,
    openTables: model.listTables('open'),
    closedTables: model.listTables('closed', 10),
    board: model.leaderboard(),
    memberCount: model.memberCount(),
    maxMembers: MAX_MEMBERS,
  }));
});

// ---------- Starting and editing a table ----------

const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

function readTableSettings(body) {
  const base = Number(body.base);
  const maxTai = Number(body.max_tai);
  if (!STAKES.includes(base) || !MAX_TAI_OPTIONS.includes(maxTai)) return null;

  const names = asList(body.bonus_name);
  const units = asList(body.bonus_units);
  const payers = asList(body.bonus_payer);
  const categories = asList(body.bonus_category);
  const validCategory = (c) => (CATEGORIES.some((cat) => cat.key === c) ? c : 'other');
  const bonuses = names
    .map((name, i) => ({
      name: String(name).trim().slice(0, 60),
      units: Math.floor(Number(units[i])),
      one_payer: payers[i] === 'one' ? 1 : 0,
      category: validCategory(categories[i]),
    }))
    .filter((b) => b.name && b.units > 0 && b.units <= 100);

  return {
    name: String(body.name || '').trim().slice(0, 40) || 'Mahjong night',
    base,
    maxTai,
    shooterPaysAll: body.style === 'shooter',
    bonuses,
  };
}

app.get('/tables/new', (req, res) => {
  res.send(views.tableFormPage({
    user: req.user,
    err: req.query.err,
    members: model.allMembers(),
    settings: { name: '', base: 20, maxTai: 5, shooterPaysAll: true, bonuses: DEFAULT_BONUSES },
    stakes: STAKES,
    maxTaiOptions: MAX_TAI_OPTIONS,
  }));
});

app.post('/tables', (req, res) => {
  const settings = readTableSettings(req.body);
  if (!settings) return res.redirect('/tables/new?err=incomplete');

  // You always sit at a table you start. Then add 2 or 3 others.
  const memberIds = new Set(model.allMembers().map((m) => m.id));
  const picked = asList(req.body.players).map(Number).filter((id) => memberIds.has(id) && id !== req.user.id);
  const playerIds = [req.user.id, ...new Set(picked)];
  if (playerIds.length < 3 || playerIds.length > 4) return res.redirect('/tables/new?err=players');

  const id = model.createTable({ hostId: req.user.id, playerIds, ...settings });
  res.redirect(`/tables/${id}`);
});

// Find the table in the URL, or show "not found".
function withTable(req, res, next) {
  const table = model.loadTable(Number(req.params.id));
  if (!table) return res.status(404).send(views.notFoundPage({ user: req.user }));
  req.table = table;
  req.isSeated = table.players.some((p) => p.id === req.user.id);
  req.isHost = table.host_id === req.user.id;
  next();
}

// THE RULE: once a night is closed, nothing changes; while open, only people
// sitting at the table can log money.
function canLogMoney(req, res, next) {
  if (req.table.status !== 'open') return res.redirect(`/tables/${req.table.id}?err=closed`);
  if (!req.isSeated) return res.redirect(`/tables/${req.table.id}?err=notseated`);
  next();
}

function hostOnly(req, res, next) {
  if (!req.isHost) return res.redirect(`/tables/${req.table.id}?err=host`);
  if (req.table.status !== 'open') return res.redirect(`/tables/${req.table.id}?err=closed`);
  next();
}

app.get('/tables/:id/edit', withTable, hostOnly, (req, res) => {
  const t = req.table;
  res.send(views.tableFormPage({
    user: req.user,
    err: req.query.err,
    table: t,
    settings: { name: t.name, base: t.base_cents, maxTai: t.max_tai, shooterPaysAll: !!t.shooter_pays_all, bonuses: t.bonuses },
    stakes: STAKES,
    maxTaiOptions: MAX_TAI_OPTIONS,
  }));
});

app.post('/tables/:id/edit', withTable, hostOnly, (req, res) => {
  const settings = readTableSettings(req.body);
  if (!settings) return res.redirect(`/tables/${req.table.id}/edit?err=incomplete`);
  model.updateTable(req.table.id, settings);
  res.redirect(`/tables/${req.table.id}?saved=settings`);
});

app.post('/tables/:id/close', withTable, hostOnly, (req, res) => {
  model.closeTable(req.table.id);
  res.redirect(`/tables/${req.table.id}`);
});

// ---------- The table screen ----------

app.get('/tables/:id', withTable, (req, res) => {
  const t = req.table;
  // Never reuse a cached page: its form tokens are one-time.
  res.set('Cache-Control', 'no-store');
  res.send(views.tablePage({
    user: req.user,
    t,
    isSeated: req.isSeated,
    isHost: req.isHost,
    err: req.query.err,
    done: req.query.done ? model.getPayout(t.id, Number(req.query.done)) : null,
    undone: req.query.undone === '1',
    duplicate: req.query.dup === '1',
    savedSettings: req.query.saved === 'settings',
    myLast: req.isSeated ? model.lastPayoutBy(t.id, req.user.id) : null,
  }));
});

// ---------- Logging money (the shared action) ----------

// After saving, go back to the same tab (#win, #bonus or #other).
function save(req, res, label, lines, tab) {
  const { id, duplicate, stale } = model.recordPayout(req.table.id, label, req.user.id, lines, req.body.token);
  if (stale) return res.redirect(`/tables/${req.table.id}?err=stale`);
  res.redirect(`/tables/${req.table.id}?done=${id}${duplicate ? '&dup=1' : ''}#${tab}`);
}

// Every save form carries a one-time token. No token means an old page from before
// tokens existed, so don't guess: ask them to look again.
function needToken(req, res, next) {
  if (!/^[0-9a-f-]{36}$/i.test(String(req.body.token || ''))) return res.redirect(`/tables/${req.table.id}?err=stale`);
  next();
}

function nameOf(table, id) {
  return table.players.find((p) => p.id === id)?.name;
}

app.post('/tables/:id/win', withTable, canLogMoney, needToken, (req, res) => {
  const t = req.table;
  const winner = Number(req.body.winner);
  const tai = Number(req.body.tai);
  const paidBy = req.body.paidby;
  if (!Number.isInteger(tai) || tai < 1 || tai > t.max_tai || !paidBy) {
    return res.redirect(`/tables/${t.id}?err=incomplete`);
  }
  const shooter = paidBy === 'self' ? null : Number(paidBy);
  let lines;
  try {
    lines = winLines({
      players: t.players.map((p) => p.id), winner, tai, shooter,
      baseCents: t.base_cents, maxTai: t.max_tai, shooterPaysAll: !!t.shooter_pays_all,
    });
  } catch {
    return res.redirect(`/tables/${t.id}?err=incomplete`);
  }
  const how = shooter == null ? 'self-drawn' : `${nameOf(t, shooter)} discarded`;
  save(req, res, `${nameOf(t, winner)} won ${tai} tai (${how})`, lines, 'win');
});

app.post('/tables/:id/bonus', withTable, canLogMoney, needToken, (req, res) => {
  const t = req.table;
  const bonus = t.bonuses.find((b) => b.id === Number(req.body.bonus));
  if (!bonus) return res.redirect(`/tables/${t.id}?err=incomplete`);
  const collector = Number(req.body.collector);
  const payer = bonus.one_payer ? Number(req.body.payer) : null;
  let lines;
  try {
    lines = bonusLines({ players: t.players.map((p) => p.id), collector, units: bonus.units, payer, baseCents: t.base_cents });
  } catch {
    return res.redirect(`/tables/${t.id}?err=incomplete`);
  }
  save(req, res, `${nameOf(t, collector)}: ${bonus.name}`, lines, 'bonus');
});

app.post('/tables/:id/other', withTable, canLogMoney, needToken, (req, res) => {
  const t = req.table;
  const from = Number(req.body.from);
  const to = Number(req.body.to);
  const cents = Math.round(Number(req.body.amount) * 100);
  if (!nameOf(t, from) || !nameOf(t, to) || from === to) return res.redirect(`/tables/${t.id}?err=incomplete`);
  if (!Number.isFinite(cents) || cents <= 0 || cents > 1_000_000) return res.redirect(`/tables/${t.id}?err=amount`);
  const note = String(req.body.note || '').trim().slice(0, 40);
  save(req, res, `${nameOf(t, from)} paid ${nameOf(t, to)} ${money(cents)}${note ? ` (${note})` : ''}`, [{ from, to, cents }], 'other');
});

// You can only undo the last thing *you* logged.
app.post('/tables/:id/undo', withTable, canLogMoney, (req, res) => {
  const last = model.lastPayoutBy(req.table.id, req.user.id);
  if (!last) return res.redirect(`/tables/${req.table.id}?err=nothing`);
  // A page from before this deploy has no payout_id.
  if (!/^\d+$/.test(String(req.body.payout_id || ''))) return res.redirect(`/tables/${req.table.id}?err=stale`);
  // Only undo the entry the page showed; if it's gone or changed, do nothing.
  if (!model.deleteLastPayoutIf(req.table.id, req.user.id, Number(req.body.payout_id))) {
    return res.redirect(`/tables/${req.table.id}?err=undostale`);
  }
  res.redirect(`/tables/${req.table.id}?undone=1`);
});

app.use((req, res) => res.status(404).send(views.notFoundPage({ user: req.user })));

// Listen on every network address, so phones on the same Wi-Fi can join.
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Tai Tally is running at http://localhost:${PORT}`);
  for (const nets of Object.values(os.networkInterfaces())) {
    for (const net of nets ?? []) {
      if (net.family === 'IPv4' && !net.internal) console.log(`  On your phone (same Wi-Fi): http://${net.address}:${PORT}`);
    }
  }
});
