// Money maths for Tai Tally.
// This one file is used by the server (to save payouts) and by the browser
// (to preview them before you tap Save), so both always agree.
// Every amount is a whole number of cents, which avoids rounding errors.

// What a non-shooter pays for a win. Each extra tai doubles it, up to the table's limit.
// Stakes "50c/$1" are stored as 50 (the first number). 1 tai is the second number:
// $1 from each non-shooter, $2 from the shooter. 2 tai = $2 / $4, 3 tai = $4 / $8 ...
export function taiValue(baseCents, tai, maxTai) {
  const t = Math.min(Math.max(1, tai), maxTai);
  return baseCents * 2 ** t;
}

// Who pays whom when someone wins a hand.
// - Self-drawn (shooter is null): everyone else pays double.
// - Won off a discard, standard: the shooter pays double, the others pay single.
// - Won off a discard, "shooter pays all": the shooter covers everyone's share.
export function winLines({ players, winner, tai, shooter, baseCents, maxTai, shooterPaysAll }) {
  if (!players.includes(winner)) throw new Error('The winner must be at the table.');
  const unit = taiValue(baseCents, tai, maxTai);
  const others = players.filter((p) => p !== winner);

  if (shooter == null) {
    return others.map((p) => ({ from: p, to: winner, cents: unit * 2 }));
  }
  if (!others.includes(shooter)) throw new Error('The discarder must be another player at the table.');
  if (shooterPaysAll) {
    return [{ from: shooter, to: winner, cents: unit * 2 + unit * (others.length - 1) }];
  }
  return others.map((p) => ({ from: p, to: winner, cents: p === shooter ? unit * 2 : unit }));
}

// One unit of an instant payout is the second stake number: $1 at 50c/$1.
export function unitValue(baseCents) {
  return baseCents * 2;
}

// Instant payouts (animals, flowers, kongs...). "units" are multiples of unitValue.
// payer null = everyone else at the table pays; otherwise just that one person pays.
export function bonusLines({ players, collector, units, payer, baseCents }) {
  if (!players.includes(collector)) throw new Error('The collector must be at the table.');
  const cents = units * unitValue(baseCents);
  if (payer == null) {
    return players.filter((p) => p !== collector).map((p) => ({ from: p, to: collector, cents }));
  }
  if (payer === collector || !players.includes(payer)) throw new Error('Pick someone else at the table to pay.');
  return [{ from: payer, to: collector, cents }];
}

// Running total for each player: positive = up, negative = down.
export function balances(players, lines) {
  const totals = new Map(players.map((p) => [p, 0]));
  for (const { from, to, cents } of lines) {
    totals.set(from, (totals.get(from) ?? 0) - cents);
    totals.set(to, (totals.get(to) ?? 0) + cents);
  }
  return totals;
}

// Turn balances into as few real-world payments as possible.
// Biggest loser pays biggest winner first, then repeat.
export function settleUp(totals) {
  const owe = [];
  const owed = [];
  for (const [p, c] of totals) {
    if (c < 0) owe.push({ p, c: -c });
    else if (c > 0) owed.push({ p, c });
  }
  owe.sort((a, b) => b.c - a.c);
  owed.sort((a, b) => b.c - a.c);

  const payments = [];
  let i = 0;
  let j = 0;
  while (i < owe.length && j < owed.length) {
    const cents = Math.min(owe[i].c, owed[j].c);
    payments.push({ from: owe[i].p, to: owed[j].p, cents });
    owe[i].c -= cents;
    owed[j].c -= cents;
    if (owe[i].c === 0) i++;
    if (owed[j].c === 0) j++;
  }
  return payments;
}

// 120 -> "$1.20"; with sign: "+$1.20" / "−$1.20"
export function money(cents, { sign = false } = {}) {
  const text = `$${(Math.abs(cents) / 100).toFixed(2)}`;
  if (!sign || cents === 0) return text;
  return (cents > 0 ? '+' : '−') + text;
}

// 20 -> "20c", 100 -> "$1", 150 -> "$1.50"
export function shortMoney(cents) {
  if (cents < 100) return `${cents}c`;
  return cents % 100 === 0 ? `$${cents / 100}` : money(cents);
}

// Stakes are named the Singapore way, e.g. "50c/$1": 1 tai is $1 from each non-shooter, $2 from the shooter.
export function stakeLabel(baseCents) {
  return `${shortMoney(baseCents)}/${shortMoney(baseCents * 2)}`;
}
