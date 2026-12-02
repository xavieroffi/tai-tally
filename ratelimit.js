// A small in-memory rate limiter: allows `max` attempts per `windowMs` for each key (the IP address by default).
// Counts live only in memory, so they reset when the app restarts.
//
// Use it as middleware (every request counts), or by hand with limiter.take(req) / limiter.refund(req)
// when only some attempts should count, such as failed logins.
export function rateLimit({ windowMs, max, onLimit, now = Date.now, key = (req) => req.ip }) {
  const hits = new Map(); // key -> { count, resetAt }
  let nextSweep = now() + windowMs;

  // Forget keys whose window has ended, so the map can't grow forever.
  function sweep(time) {
    if (time < nextSweep) return;
    for (const [k, hit] of hits) if (hit.resetAt <= time) hits.delete(k);
    nextSweep = time + windowMs;
  }

  // Counts one attempt. Returns 0 if it is allowed, or the seconds to wait if it is over the limit.
  function take(req) {
    const time = now();
    sweep(time);
    const k = key(req);
    let hit = hits.get(k);
    if (!hit || hit.resetAt <= time) {
      hit = { count: 0, resetAt: time + windowMs };
      hits.set(k, hit);
    }
    hit.count++;
    return hit.count > max ? Math.max(1, Math.ceil((hit.resetAt - time) / 1000)) : 0;
  }

  // Gives an attempt back (used when a login turns out to be successful).
  function refund(req) {
    const hit = hits.get(key(req));
    if (hit && hit.count > 0) hit.count--;
  }

  function limiter(req, res, next) {
    const wait = take(req);
    if (!wait) return next();
    res.set('Retry-After', String(wait));
    if (onLimit) return onLimit(req, res);
    return res.status(429).send('Too many attempts. Please wait a few minutes and try again.');
  }
  limiter.take = take;
  limiter.refund = refund;
  return limiter;
}
