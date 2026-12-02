// The HTML for every page. Plain template strings: no build step needed.
import crypto from 'node:crypto';
import { money, shortMoney, stakeLabel, taiValue, unitValue, settleUp } from './public/payouts.js';
import { CATEGORIES } from './config.js';

// Make user-typed text safe to put inside HTML.
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ERRORS = {
  login: 'Wrong username or password.',
  slow: 'Too many attempts. Please wait a few minutes and try again.',
  code: "That group code isn't right. Ask whoever runs the group.",
  taken: 'That username is taken. Try another.',
  full: 'The group is full (10 members).',
  short: 'Your password needs at least 6 characters.',
  missing: 'Please fill in every field.',
  players: 'Pick 2 or 3 other players, so the table has 3 or 4.',
  closed: 'This night has ended, so the money is locked.',
  notseated: 'Only players at this table can log money.',
  host: 'Only the host can do that.',
  incomplete: 'Something was missing. Pick each option and try again.',
  amount: 'Enter an amount above $0.',
  nothing: 'You have nothing to undo here.',
  stale: 'This page was out of date, so nothing was saved. Check the balances and try again.',
  undostale: 'Your last entry changed since this page loaded, so nothing was undone. Check it and try again.',
};

function alertBox(err) {
  return err && ERRORS[err] ? `<p class="alert" role="alert">${ERRORS[err]}</p>` : '';
}

const tone = (cents) => (cents > 0 ? 'up' : cents < 0 ? 'down' : 'even');

function layout({ title, user, body, script = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)} · Tai Tally</title>
  <link rel="stylesheet" href="/style.css">
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  <script src="/confirm.js" defer></script>
</head>
<body>
  <header class="top">
    <a class="brand" href="/"><span class="tile" aria-hidden="true">台</span> Tai Tally</a>
    ${user ? `<form method="post" action="/logout" class="who"><span>${esc(user.display_name)}</span><button class="link">Log out</button></form>` : ''}
  </header>
  <main>${body}</main>
  ${script}
</body>
</html>`;
}

// ---------- Login / join ----------

export function loginPage({ err }) {
  return layout({
    title: 'Log in',
    body: `
<section class="card narrow">
  <h1>Log in</h1>
  <p class="muted">Your group's mahjong money, without the chips.</p>
  ${alertBox(err)}
  <form method="post" action="/login" class="stack">
    <label>Username <input name="username" autocomplete="username" required autofocus></label>
    <label>Password <input name="password" type="password" autocomplete="current-password" required></label>
    <button class="btn primary">Log in</button>
  </form>
  <p class="muted small">New to the group? <a href="/register">Join with the group code</a></p>
</section>`,
  });
}

export function registerPage({ err, memberCount, maxMembers }) {
  const full = memberCount >= maxMembers;
  return layout({
    title: 'Join',
    body: `
<section class="card narrow">
  <h1>Join the group</h1>
  <p class="muted">${memberCount} of ${maxMembers} spots taken.</p>
  ${alertBox(err)}
  ${full ? '<p class="alert">The group is full.</p>' : `
  <form method="post" action="/register" class="stack">
    <label>Your name (what others see) <input name="display_name" maxlength="30" required autofocus></label>
    <label>Username <input name="username" maxlength="30" autocomplete="username" required></label>
    <label>Password <input name="password" type="password" minlength="6" autocomplete="new-password" required></label>
    <label>Group code <input name="code" autocomplete="off" required></label>
    <button class="btn primary">Join</button>
  </form>`}
  <p class="muted small">Already a member? <a href="/login">Log in</a></p>
</section>`,
  });
}

// ---------- Home ----------

function tableCard(t) {
  return `
<a class="card table-link" href="/tables/${t.id}">
  <div class="row"><strong>${esc(t.name)}</strong><span class="pill">${stakeLabel(t.base_cents)}</span></div>
  <ul class="mini">
    ${t.players.map((p) => {
      const c = t.totals.get(p.id);
      return `<li><span>${esc(p.name)}</span><b class="${tone(c)}">${money(c, { sign: true })}</b></li>`;
    }).join('')}
  </ul>
</a>`;
}

export function homePage({ user, openTables, closedTables, board, memberCount, maxMembers }) {
  return layout({
    title: 'Home',
    user,
    body: `
<div class="row heading">
  <h1>Tables</h1>
  <a class="btn primary" href="/tables/new">+ New table</a>
</div>
${openTables.length ? openTables.map(tableCard).join('') : '<p class="card muted">No table running. Start one when you sit down to play.</p>'}

<h2>Leaderboard</h2>
<section class="card">
  <ol class="board">
    ${board.map((m, i) => `
    <li class="${m.id === user.id ? 'me' : ''}">
      <span class="rank">${i + 1}</span>
      <span class="name">${esc(m.name)}<small>${m.tables} table${m.tables === 1 ? '' : 's'}</small></span>
      <b class="${tone(m.net)}">${money(m.net, { sign: true })}</b>
    </li>`).join('')}
  </ol>
  <p class="muted small">${memberCount} of ${maxMembers} members · all-time net across every table</p>
</section>

${closedTables.length ? `<h2>Past nights</h2>${closedTables.map(tableCard).join('')}` : ''}`,
  });
}

// ---------- New / edit table ----------

export function tableFormPage({ user, err, members, table, settings, stakes, maxTaiOptions }) {
  const editing = Boolean(table);
  const blank = { category: 'other', name: '', units: '', one_payer: 0 };
  const bonusRows = [...settings.bonuses, blank, blank];
  return layout({
    title: editing ? 'Table settings' : 'New table',
    user,
    body: `
<a class="back" href="${editing ? `/tables/${table.id}` : '/'}">← Back</a>
<h1>${editing ? 'Table settings' : 'New table'}</h1>
${alertBox(err)}
<form method="post" action="${editing ? `/tables/${table.id}/edit` : '/tables'}" class="stack">
  <section class="card stack">
    <label>Name <input name="name" maxlength="40" value="${esc(settings.name)}" placeholder="e.g. Friday at Ah Ma's"></label>

    ${editing ? '' : `
    <fieldset>
      <legend>Who's playing? <span class="muted small">(you + 2 or 3 others)</span></legend>
      <div class="chips">
        ${members.map((m) => m.id === user.id
          ? `<label class="chip"><input type="checkbox" checked disabled><span>${esc(m.name)} (you)</span></label>`
          : `<label class="chip"><input type="checkbox" name="players" value="${m.id}"><span>${esc(m.name)}</span></label>`).join('')}
      </div>
      ${members.length < 3 ? '<p class="muted small">You need at least 3 members. Share the group code so friends can join.</p>' : ''}
    </fieldset>`}

    <label>Stakes
      <select name="base">
        ${stakes.map((s) => `<option value="${s}" ${s === settings.base ? 'selected' : ''}>${stakeLabel(s)}</option>`).join('')}
      </select>
    </label>
    <label>Tai limit
      <select name="max_tai">
        ${maxTaiOptions.map((n) => `<option value="${n}" ${n === settings.maxTai ? 'selected' : ''}>${n} tai</option>`).join('')}
      </select>
    </label>
    <fieldset>
      <legend>When someone wins off a discard</legend>
      <label class="radio"><input type="radio" name="style" value="standard" ${settings.shooterPaysAll ? '' : 'checked'}> Shooter pays double, everyone else pays single</label>
      <label class="radio"><input type="radio" name="style" value="shooter" ${settings.shooterPaysAll ? 'checked' : ''}> Shooter pays for everyone</label>
      <p class="muted small">At 50c/$1, 1 tai is $1 from each player and $2 from the shooter, so "shooter pays for everyone" is $4. Self-drawn: everyone pays the shooter amount.</p>
    </fieldset>
  </section>

  <section class="card">
    <h2>Kongs &amp; bonuses</h2>
    <p class="muted small">Kongs, animals, flowers and anything else your table pays out on the spot.
      1 unit = the second stake number (e.g. $1 at 50c/$1). "One person" is for things like a kong off a discard,
      where only the discarder pays. Clear a name to remove that row.</p>
    <div class="bonus-rows">
      <div class="bonus-head"><span>Section</span><span>Name</span><span>Units</span><span>Who pays</span></div>
      ${bonusRows.map((b) => `
      <div class="bonus-row">
        <select name="bonus_category" aria-label="Section">
          ${CATEGORIES.map((c) => `<option value="${c.key}" ${c.key === (b.category || 'other') ? 'selected' : ''}>${c.label}</option>`).join('')}
        </select>
        <input name="bonus_name" maxlength="60" value="${esc(b.name)}" placeholder="Add another" aria-label="Payout name">
        <input name="bonus_units" type="number" min="1" max="100" inputmode="numeric" value="${esc(b.units)}" aria-label="Units">
        <select name="bonus_payer" aria-label="Who pays">
          <option value="all" ${b.one_payer ? '' : 'selected'}>Everyone</option>
          <option value="one" ${b.one_payer ? 'selected' : ''}>One person</option>
        </select>
      </div>`).join('')}
    </div>
  </section>

  <button class="btn primary big">${editing ? 'Save settings' : 'Start table'}</button>
</form>`,
  });
}

// ---------- The table ----------

function chips(name, options, { required = true } = {}) {
  return `<div class="chips">${options.map((o) => `
    <label class="chip"><input type="radio" name="${name}" value="${esc(o.value)}" ${required ? 'required' : ''}><span>${o.label}</span></label>`).join('')}
  </div>`;
}

export function tablePage({ user, t, isSeated, isHost, err, done, undone, savedSettings, myLast, duplicate }) {
  const open = t.status === 'open';
  const nameOf = (id) => esc(t.players.find((p) => p.id === id)?.name);
  const people = t.players.map((p) => ({ value: p.id, label: esc(p.name) }));
  const settle = settleUp(t.totals);

  let flash = '';
  if (done) {
    const total = done.lines.reduce((s, l) => s + l.cents, 0);
    flash = `<p class="flash">${duplicate ? 'Already saved (not logged twice)' : 'Saved'}: ${esc(done.label)} · ${nameOf(done.lines[0]?.to)} +${money(total)}</p>`;
  } else if (undone) flash = '<p class="flash">Undone.</p>';
  else if (savedSettings) flash = '<p class="flash">Settings saved.</p>';

  // Settings the browser needs to preview payouts before saving.
  const cfg = {
    players: t.players.map((p) => ({ id: p.id, name: p.name })),
    base: t.base_cents,
    maxTai: t.max_tai,
    shooterPaysAll: Boolean(t.shooter_pays_all),
    bonuses: t.bonuses.map((b) => ({ id: b.id, units: b.units, one: Boolean(b.one_payer) })),
  };

  const actions = `
<section class="card" id="log">
  <div class="tabs" role="tablist">
    <button type="button" class="tab active" data-tab="win">Win</button>
    <button type="button" class="tab" data-tab="bonus">Kong &amp; bonus</button>
    <button type="button" class="tab" data-tab="other">Other</button>
  </div>

  <form method="post" action="/tables/${t.id}/win" class="panel active" data-panel="win" id="win-form">
    <input type="hidden" name="token" value="${crypto.randomUUID()}">
    <h3>Who won?</h3>
    ${chips('winner', people)}
    <h3>How many tai?</h3>
    ${chips('tai', Array.from({ length: t.max_tai }, (_, i) => ({
      value: i + 1,
      label: `${i + 1}<small>${shortMoney(taiValue(t.base_cents, i + 1, t.max_tai))}</small>`,
    })))}
    <h3>Who discarded the winning tile?</h3>
    ${chips('paidby', [{ value: 'self', label: 'Self-drawn' }, ...people])}
    <p class="preview" id="win-preview" aria-live="polite"></p>
    <button class="btn primary big">Save win</button>
  </form>

  <form method="post" action="/tables/${t.id}/bonus" class="panel" data-panel="bonus" id="bonus-form">
    <input type="hidden" name="token" value="${crypto.randomUUID()}">
    ${t.bonuses.length ? `
    <h3>1. What happened?</h3>
    ${CATEGORIES.map((cat) => {
      const items = t.bonuses.filter((b) => (b.category || 'other') === cat.key);
      if (!items.length) return '';
      return `
    <div class="section-label">${cat.label}</div>
    <div class="chips tiles">${items.map((b) => {
      // "Exposed kong (4th tile added to a pong)" -> title + a small grey hint
      const [, title, hint] = b.name.match(/^(.*?)\s*(?:\((.*)\))?$/);
      return `
      <label class="chip"><input type="radio" name="bonus" value="${b.id}" required>
        <span>${esc(title)}${hint ? `<em>${esc(hint)}</em>` : ''}<small class="price">${shortMoney(b.units * unitValue(t.base_cents))} ${b.one_payer ? 'from one person' : 'from each player'}</small></span>
      </label>`;
    }).join('')}
    </div>`;
    }).join('')}
    <h3>2. Who got it?</h3>
    ${chips('collector', people)}
    <div id="payer-row" hidden>
      <h3>3. Who pays?</h3>
      ${chips('payer', people, { required: false })}
    </div>
    <p class="preview" id="bonus-preview" aria-live="polite"></p>
    <button class="btn primary big">Save payout</button>` : `<p class="muted">This table has no instant payouts set up.${isHost ? ` <a href="/tables/${t.id}/edit">Add some</a>.` : ''}</p>`}
  </form>

  <form method="post" action="/tables/${t.id}/other" class="panel stack" data-panel="other" id="other-form">
    <input type="hidden" name="token" value="${crypto.randomUUID()}">
    <p class="muted small">For anything else your table plays, like a penalty or a side bet.</p>
    <label>Who pays?
      <select name="from" required><option value="">Choose…</option>${people.map((p) => `<option value="${p.value}">${p.label}</option>`).join('')}</select>
    </label>
    <label>Who gets it?
      <select name="to" required><option value="">Choose…</option>${people.map((p) => `<option value="${p.value}">${p.label}</option>`).join('')}</select>
    </label>
    <label>Amount ($) <input name="amount" type="number" step="0.01" min="0.01" inputmode="decimal" required></label>
    <label>Note (optional) <input name="note" maxlength="40" placeholder="e.g. false win"></label>
    <button class="btn primary big">Save</button>
  </form>
</section>

${myLast ? `
<form method="post" action="/tables/${t.id}/undo" class="undo card" data-confirm="Undo your last entry?">
  <span class="small">Your last entry<br><b>${esc(myLast.label)}</b></span>
  <input type="hidden" name="payout_id" value="${myLast.id}"><button class="btn ghost">Undo</button>
</form>` : ''}`;

  return layout({
    title: t.name,
    user,
    body: `
<a class="back" href="/">← All tables</a>
<div class="row heading">
  <h1>${esc(t.name)}</h1>
  <span class="pill">${stakeLabel(t.base_cents)}</span>
</div>
<p class="muted small">Up to ${t.max_tai} tai · ${t.shooter_pays_all ? 'shooter pays for everyone' : 'shooter pays double'} · host ${esc(t.host_name)}</p>
${alertBox(err)}
${flash}

<section class="balances">
  ${t.players.map((p) => {
    const c = t.totals.get(p.id);
    return `<div class="balance ${p.id === user.id ? 'me' : ''}"><span>${esc(p.name)}${p.id === user.id ? ' (you)' : ''}</span><b class="${tone(c)}">${money(c, { sign: true })}</b></div>`;
  }).join('')}
</section>

${!open ? '<p class="card notice">This night has ended. The money is locked.</p>'
  : isSeated ? actions
  : '<p class="card notice">You are not at this table, so you can watch but not log money.</p>'}

<section class="card">
  <h2>${open ? 'Settle up (if you stopped now)' : 'Settle up'}</h2>
  ${settle.length
    ? `<ul class="settle">${settle.map((s) => `<li><span><b>${nameOf(s.from)}</b> pays <b>${nameOf(s.to)}</b></span><b class="amt">${money(s.cents)}</b></li>`).join('')}</ul>`
    : '<p class="muted">Everyone is square.</p>'}
</section>

${isHost && open ? `
<div class="host-tools">
  <a class="btn ghost" href="/tables/${t.id}/edit">Table settings</a>
  <form method="post" action="/tables/${t.id}/close" data-confirm="End the night? Balances will be locked and nobody can change them.">
    <button class="btn danger">End night</button>
  </form>
</div>` : ''}`,
    script: open && isSeated
      ? `<script type="application/json" id="cfg">${JSON.stringify(cfg).replace(/</g, '\\u003c')}</script>
  <script type="module" src="/table.js"></script>`
      : '',
  });
}

export function notFoundPage({ user }) {
  return layout({ title: 'Not found', user, body: '<section class="card"><h1>Not found</h1><p><a href="/">Back to tables</a></p></section>' });
}
