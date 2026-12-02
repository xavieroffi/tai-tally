import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rateLimit } from './ratelimit.js';

// Runs the limiter once and says whether the request got through (or what it was blocked with).
function hit(limiter, ip) {
  const result = { passed: false, headers: {} };
  const res = {
    set(k, v) { result.headers[k] = v; return this; },
    status(code) { result.status = code; return this; },
    send() { return this; },
  };
  limiter({ ip }, res, () => { result.passed = true; });
  return result;
}

test('allows up to max requests, then blocks with 429', () => {
  const limiter = rateLimit({ windowMs: 1000, max: 3, onLimit: (req, res) => res.status(429).send('') });
  for (let i = 0; i < 3; i++) assert.equal(hit(limiter, 'a').passed, true);
  const blocked = hit(limiter, 'a');
  assert.equal(blocked.passed, false);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers['Retry-After']) >= 1);
});

test('each IP has its own count', () => {
  const limiter = rateLimit({ windowMs: 1000, max: 1 });
  assert.equal(hit(limiter, 'a').passed, true);
  assert.equal(hit(limiter, 'a').passed, false);
  assert.equal(hit(limiter, 'b').passed, true);
});

test('the count resets after the window', () => {
  let time = 0;
  const limiter = rateLimit({ windowMs: 1000, max: 1, now: () => time });
  assert.equal(hit(limiter, 'a').passed, true);
  assert.equal(hit(limiter, 'a').passed, false);
  time = 1000;
  assert.equal(hit(limiter, 'a').passed, true);
});

test('uses onLimit when given, and a default 429 otherwise', () => {
  let called = 0;
  const custom = rateLimit({ windowMs: 1000, max: 0, onLimit: (req, res) => { called++; res.status(429).send(''); } });
  assert.equal(hit(custom, 'a').status, 429);
  assert.equal(called, 1);
  const plain = rateLimit({ windowMs: 1000, max: 0 });
  assert.equal(hit(plain, 'a').status, 429);
});

test('take() counts and refund() gives an attempt back', () => {
  const limiter = rateLimit({ windowMs: 1000, max: 2 });
  const req = { ip: 'a' };
  assert.equal(limiter.take(req), 0);
  assert.equal(limiter.take(req), 0);
  limiter.refund(req);
  assert.equal(limiter.take(req), 0);
  assert.ok(limiter.take(req) >= 1);
});

test('a key function can group attempts by something other than the IP', () => {
  const limiter = rateLimit({ windowMs: 1000, max: 1, key: (req) => req.name });
  assert.equal(limiter.take({ ip: 'a', name: 'zed' }), 0);
  assert.ok(limiter.take({ ip: 'b', name: 'zed' }) >= 1);
  assert.equal(limiter.take({ ip: 'a', name: 'amy' }), 0);
});
