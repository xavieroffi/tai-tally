import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { parseTrustProxy } from './config.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-auth-'));
const dbFile = (name) => path.join(dir, name);
let auth;

before(async () => {
  // auth.js opens the database when imported, so point it at a temp file first.
  process.env.DB_PATH = dbFile('auth.db');
  auth = await import('./auth.js');
});

after(async () => {
  (await import('./db.js')).db.close(); // Windows can't delete a file that is still open
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('a password verifies against its own hash, and a wrong one does not', async () => {
  const stored = await auth.hashPassword('mahjong123');
  assert.equal(await auth.verifyPassword('mahjong123', stored), true);
  assert.equal(await auth.verifyPassword('mahjong124', stored), false);
});

test('hashes made with the old synchronous scrypt still verify', async () => {
  const salt = crypto.randomBytes(16);
  const old = `${salt.toString('hex')}:${crypto.scryptSync('oldpass1', salt, 64).toString('hex')}`;
  assert.equal(await auth.verifyPassword('oldpass1', old), true);
  assert.equal(await auth.verifyPassword('nope', old), false);
});

test('seed.js refuses to wipe a database that has users, unless --force', () => {
  const env = { ...process.env, DB_PATH: dbFile('seed.db') };
  const run = (...args) => spawnSync(process.execPath, ['seed.js', ...args], { env, encoding: 'utf8' });
  assert.equal(run().status, 0);
  const second = run();
  assert.equal(second.status, 1);
  assert.match(second.stderr, /Refusing to seed/);
  assert.equal(run('--force').status, 0);
});

// Asks the system for a port nobody is using.
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

test('TRUST_PROXY text is read case-insensitively', () => {
  for (const off of [undefined, '', 'false', 'FALSE', 'no', '0']) assert.equal(parseTrustProxy(off), false);
  for (const on of ['true', 'TRUE', 'True', 'yes']) assert.equal(parseTrustProxy(on), true);
  assert.equal(parseTrustProxy('2'), 2);
  assert.equal(parseTrustProxy('loopback'), 'loopback');
  assert.equal(parseTrustProxy('Loopback'), 'loopback');
  assert.equal(parseTrustProxy('10.0.0.0/8, 127.0.0.1'), '10.0.0.0/8, 127.0.0.1');
});

// Starts the real server on a temp database and runs `body(baseUrl)`.
async function withServer(dbName, body) {
  const port = await freePort();
  const server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, DB_PATH: dbFile(dbName), PORT: String(port) },
    stdio: 'ignore',
  });
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 50; i++) {
      try { await fetch(`${base}/login`); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    await body(base);
  } finally {
    server.kill();
  }
}

const post = (base, route, fields) => fetch(base + route, {
  method: 'POST', redirect: 'manual',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields),
});
const join = (base, username) => post(base, '/register', { display_name: username, username, password: 'secret1', code: 'MAHJONG' });
const where = (res) => res.headers.get('location');

test('two joins at once with the same username: one wins, the other is "taken" (no 500)', async () => {
  await withServer('race1.db', async (base) => {
    const results = await Promise.all([join(base, 'dup'), join(base, 'dup')]);
    assert.deepEqual(results.map((r) => r.status), [302, 302]);
    assert.deepEqual(results.map(where).sort(), ['/', '/register?err=taken']);
  });
});

test('joins at once cannot push the group past 10 members', async () => {
  const env = { ...process.env, DB_PATH: dbFile('race2.db') };
  assert.equal(spawnSync(process.execPath, ['seed.js'], { env }).status, 0); // 6 members already
  await withServer('race2.db', async (base) => {
    const results = await Promise.all(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => join(base, `new${n}`)));
    const places = results.map(where);
    assert.equal(places.filter((p) => p === '/').length, 4);
    assert.equal(places.filter((p) => p === '/register?err=full').length, 2);
  });
});

test('failed logins are limited per IP and per username; good logins do not use up the limit', async () => {
  await withServer('limit.db', async (base) => {
    await join(base, 'zed');
    for (let i = 0; i < 15; i++) {
      const ok = await post(base, '/login', { username: 'zed', password: 'secret1' });
      assert.equal(ok.status, 302);
      assert.equal(where(ok), '/');
    }
    for (let i = 0; i < 10; i++) {
      assert.equal(where(await post(base, '/login', { username: 'zed', password: 'wrong' })), '/login?err=login');
    }
    const blocked = await post(base, '/login', { username: 'zed', password: 'wrong' });
    assert.equal(blocked.status, 429);
    assert.match(await blocked.text(), /Too many attempts/);
    // Same IP, so even the right password is blocked now.
    assert.equal((await post(base, '/login', { username: 'zed', password: 'secret1' })).status, 429);
  });
});
