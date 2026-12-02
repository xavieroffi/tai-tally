// Table screen: switches tabs and previews who pays what before you tap Save.
// Uses the same maths file as the server, so the preview always matches.
import { winLines, bonusLines, money } from '/payouts.js';

document.documentElement.classList.add('js');
const cfg = JSON.parse(document.getElementById('cfg').textContent);
const nameOf = (id) => cfg.players.find((p) => p.id === id)?.name ?? '?';
const playerIds = cfg.players.map((p) => p.id);

// Tabs
const tabs = document.querySelectorAll('.tab');
function showTab(name) {
  for (const t of tabs) t.classList.toggle('active', t.dataset.tab === name);
  for (const panel of document.querySelectorAll('.panel')) {
    panel.classList.toggle('active', panel.dataset.panel === name);
  }
}
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    showTab(tab.dataset.tab);
    history.replaceState(null, '', `#${tab.dataset.tab}`);
  });
}
// Reopen the tab you were on (the server adds #bonus etc. after saving)
const fromUrl = location.hash.slice(1);
if ([...tabs].some((t) => t.dataset.tab === fromUrl)) showTab(fromUrl);

// Lock a form while it sends, so a double tap can't save twice.
// This listener runs last (bubble phase), after any confirm() handlers.
document.addEventListener('submit', (e) => {
  const form = e.target;
  if (e.defaultPrevented || !form.matches('main form[method="post"]')) return;
  if (form.dataset.sending) return e.preventDefault();
  form.dataset.sending = '1';
  const button = form.querySelector('button');
  if (button) {
    button.dataset.label = button.textContent;
    button.textContent = 'Saving…';
    button.disabled = true;
  }
});
// While a form is sending, keep the preview from re-enabling its button.
document.addEventListener('change', (e) => {
  if (e.target.form?.dataset.sending) e.stopImmediatePropagation();
}, true);
// Coming back with the Back button can show an old page with used-up tokens: load a fresh one.
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});

const picked = (form, name) => form.querySelector(`input[name="${name}"]:checked`)?.value ?? null;

// Hide a player's own chip where it makes no sense (you can't pay yourself).
function hidePlayer(form, name, playerId) {
  for (const input of form.querySelectorAll(`input[name="${name}"]`)) {
    const hide = Number(input.value) === playerId;
    input.closest('label').hidden = hide;
    if (hide) input.checked = false;
  }
}

// Built from DOM nodes, not an HTML string, so player names can never run as markup.
function describe(lines) {
  const total = lines.reduce((s, l) => s + l.cents, 0);
  const who = lines.map((l) => `${nameOf(l.from)} ${money(l.cents)}`).join(' · ');
  const head = document.createElement('b');
  head.textContent = `${nameOf(lines[0].to)} +${money(total)}`;
  return [head, document.createElement('br'), who];
}

function setPreview(form, el, lines) {
  el.replaceChildren(...(lines ? describe(lines) : []));
  form.querySelector('button').disabled = !lines;
}

const win = document.getElementById('win-form');
if (win) {
  const preview = document.getElementById('win-preview');
  const update = () => {
    const winner = Number(picked(win, 'winner'));
    hidePlayer(win, 'paidby', winner);
    const tai = Number(picked(win, 'tai'));
    const paidBy = picked(win, 'paidby');
    let lines = null;
    if (winner && tai && paidBy) {
      lines = winLines({
        players: playerIds, winner, tai, shooter: paidBy === 'self' ? null : Number(paidBy),
        baseCents: cfg.base, maxTai: cfg.maxTai, shooterPaysAll: cfg.shooterPaysAll,
      });
    }
    setPreview(win, preview, lines);
  };
  win.addEventListener('change', update);
  update();
}

const bonus = document.getElementById('bonus-form');
if (bonus && document.getElementById('bonus-preview')) {
  const preview = document.getElementById('bonus-preview');
  const payerRow = document.getElementById('payer-row');
  const update = () => {
    const collector = Number(picked(bonus, 'collector'));
    const type = cfg.bonuses.find((b) => b.id === Number(picked(bonus, 'bonus')));
    payerRow.hidden = !type?.one;
    hidePlayer(bonus, 'payer', collector);
    const payer = Number(picked(bonus, 'payer')) || null;
    let lines = null;
    if (collector && type && (!type.one || payer)) {
      lines = bonusLines({ players: playerIds, collector, units: type.units, payer: type.one ? payer : null, baseCents: cfg.base });
    }
    setPreview(bonus, preview, lines);
  };
  bonus.addEventListener('change', update);
  update();
}
