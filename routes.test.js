import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

// Run the real server against a temp database and talk to it over HTTP.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-routes-'));
const dbPath = path.join(dir, 'test.db');
let child;
let base;
let cookie;

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

const post = (url, fields, ck = cookie) => fetch(base + url, {
  method: 'POST',
  redirect: 'manual',
  headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: ck },
  body: new URLSearchParams(fields),
});
const location = (res) => res.headers.get('location');
const payoutCount = () => {
  const d = new DatabaseSync(dbPath);
  const n = d.prepare('SELECT COUNT(*) AS n FROM payouts').get().n;
  d.close();
  return n;
};

before(async () => {
  const port = await freePort();
  base = `http://localhost:${port}`;
  child = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, DB_PATH: dbPath, PORT: String(port), GROUP_CODE: 'TEST' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`server exited early (code ${code})`)));
    child.stdout.on('data', (d) => {
      if (!String(d).includes('running')) return;
      child.removeAllListeners('exit');
      resolve();
    });
  });
  const cookies = [];
  for (const u of ['u1', 'u2', 'u3']) {
    const res = await post('/register', { display_name: u, username: u, password: 'secret1', code: 'TEST' }, '');
    cookies.push(res.headers.getSetCookie()[0].split(';')[0]);
  }
  cookie = cookies[0];
  const made = await post('/tables', [['players', '2'], ['players', '3'], ...Object.entries({ name: 'T', base: '20', max_tai: '5', style: 'shooter' })]);
  assert.equal(made.status, 302, String(cookies));
  assert.match(location(made), /\/tables\/1$/);
}, { timeout: 15000 });

after(async () => {
  if (child) {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await exited;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

const win = (token) => post('/tables/1/win', { ...(token ? { token } : {}), winner: '1', tai: '2', paidby: 'self' });

test('a save with no token is rejected as stale', async () => {
  const res = await win(null);
  assert.match(location(res), /err=stale/);
  assert.equal(payoutCount(), 0);
});

test('the table page is never cached', async () => {
  const res = await fetch(`${base}/tables/1`, { headers: { cookie } });
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('the same token twice saves once', async () => {
  const token = '11111111-1111-1111-1111-111111111111';
  const first = await win(token);
  const second = await win(token);
  assert.doesNotMatch(location(first), /dup=1/);
  assert.match(location(second), /dup=1/);
  assert.equal(payoutCount(), 1);
});

test('undoing twice with the same payout_id only works once', async () => {
  await win('22222222-2222-2222-2222-222222222222');
  assert.equal(payoutCount(), 2);
  const first = await post('/tables/1/undo', { payout_id: '2' });
  const second = await post('/tables/1/undo', { payout_id: '2' });
  assert.match(location(first), /undone=1/);
  assert.match(location(second), /err=undostale/);
  assert.equal(payoutCount(), 1);
});

test('undo with no payout_id is stale', async () => {
  const res = await post('/tables/1/undo', {});
  assert.match(location(res), /err=stale/);
  assert.equal(payoutCount(), 1);
});
