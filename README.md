# Tai Tally 台

**A shared money tracker for a mahjong group of up to ten people, so you don't need to buy, count or split poker chips.**

Tap who won, how many tai and who discarded, and everyone's balance updates on every phone at the table. At the end of the night, the app tells you the fewest payments needed to settle up.

<img src="demo/tai-tally-demo.gif" alt="Demo: logging in, starting a 50c/$1 table, logging a 2-tai win and a concealed kong, then settling up" width="320">

## Product thinking

**Who it's for:** one regular mahjong group of up to 10 friends or family members, with 3–4 people at a table on any given night.

**The problem:** chips cost money, get lost, and must be counted and swapped back at the end of the night. Writing amounts on paper is slow, and someone always gets the doubling wrong. People argue about what a 4-tai win off a discard is worth, or who still owes whom.

**Why this app:** it already knows your table's stakes and house rules, does the tai maths for you, and remembers the balances. It records amounts only and never moves real money: you settle in cash or PayNow as usual.

**What it deliberately leaves out:** hand-by-hand game history, tile tracking, scoring rules for which hands are worth how many tai. You count the tai, the app counts the money.

### Scope (the brief's three limits)

| | |
|---|---|
| **Main record** | A **payout**: who pays whom and how much, for one win, one instant payout (animals, flowers, kongs…) or a custom amount. |
| **Shared action** | **Log money at the table.** Anyone seated can log a win or an instant payout, and everyone's balance updates. |
| **Rule** | Only group members (joined with the group code, max 10) can see anything. Only players **seated at a table** can log money there. You can only **undo your own** last entry. Only the **host** can change the table's settings or **end the night**, which locks the balances for good. |

## How the money works

Stakes are named the Singapore way. **50c/$1** means 1 tai is $1 from each non-shooter and $2 from the shooter. Each extra tai doubles the amount, up to the table's tai limit.

| Tai | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Non-shooter pays (50c/$1) | $1 | $2 | $4 | $8 | $16 |
| Shooter pays (50c/$1) | $2 | $4 | $8 | $16 | $32 |
| Shooter pays for everyone (4 players) | $4 | $8 | $16 | $32 | $64 |

- **Won off a discard ("shooter pays for everyone", the default):** the shooter covers everyone's share: their own double share plus a single share for each other player. At 50c/$1 and 1 tai, that's $2 + $1 + $1 = $4.
- **Won off a discard (standard):** the shooter pays their double share and the others pay single shares. This is a per-table setting.
- **Self-drawn:** everyone else pays the shooter amount.
- **Kongs & bonuses** (paid on the spot, mid-round): on the **Kong & bonus** tab, pick what happened, then who got it, then (only if one person pays) who pays. Payouts are grouped into sections:
  - **Kongs:** concealed kong (2 units, everyone pays), exposed kong (1 unit, everyone pays), kong off a discard (1 unit, the discarder pays)
  - **Animals:** animal pair (1 unit), all 4 animals (2 units)
  - **Flowers:** own flower pair (1 unit), full flower set (2 units)
  - **House rules:** anything your table adds

  1 unit = the second stake number, e.g. $1 at 50c/$1. These are defaults: the host can rename, re-price, re-section, add or remove them in **Table settings**, because house rules vary.
- **Other:** any amount from one player to another, e.g. a penalty.

## Run it

You need [Node.js](https://nodejs.org) 22.5 or newer, because the app uses Node's built-in SQLite.

```powershell
npm install
npm run seed     # optional: 6 demo players + one finished night (only on an empty database)
npm start
```

Open http://localhost:3000. The terminal also prints an address like `http://192.168.x.x:3000`: open that on phones connected to the same Wi-Fi. Windows may ask you to allow Node through the firewall the first time.

- **Demo accounts** (after `npm run seed`): `alex`, `ben`, `cheryl`, `dan`, `ella`, `farid`. Password: `mahjong123`
- **Group code** for new members to join: the default `MAHJONG` is only for trying it out. It's public, so change it before real use by starting the app with a `GROUP_CODE` environment variable (the app prints a warning while the default is in use). Joining and failed logins are limited to 10 attempts per 15 minutes per IP address (and per username for logins). If the app runs behind a reverse proxy, set the `TRUST_PROXY` environment variable (for example `TRUST_PROXY=true`) so each visitor is counted separately.

```powershell
$env:GROUP_CODE = "something-secret"; npm start
```

- **Re-seeding:** `npm run seed` refuses to run if the database already has users. Use `npm run seed -- --force` to wipe everything and re-seed.

```powershell
npm test         # checks the payout maths
```

## How it's built

- **Node.js + Express** web server, with pages built as plain HTML on the server
- **SQLite** database in a single file (`data.db`), using Node's built-in `node:sqlite`
- **Login:** passwords hashed with scrypt; logins kept in the database with an HTTP-only cookie
- **Same maths on both sides:** `public/payouts.js` is used by the server to save payouts and by the browser to preview them before you tap Save

| File | What it does |
|---|---|
| `server.js` | Every page and button (routes), plus the access rules |
| `views.js` | The HTML for each page |
| `public/payouts.js` | The money maths: tai values, who pays whom, settle-up |
| `public/table.js` | Table screen tabs and the live "who pays what" preview |
| `model.js` | Reading and writing data |
| `db.js` | Database tables |
| `auth.js` | Passwords and login cookies |
| `config.js` | Group code, member limit, stake options, default instant payouts |
| `seed.js` | Demo data |
