// A small in-memory rate limiter: allows `max` requests per `windowMs` for each IP address.
// Counts live only in memory, so they reset when the app restarts.
export function rateLimit({ windowMs, max, onLimit, now = Date.now }) {
  const hits = new Map(); // ip -> { count, resetAt }
  let nextSweep = now() + windowMs;

  // Forget IPs whose window has ended, so the map can't grow forever.
  function sweep(time) {
    if (time < nextSweep) return;
    for (const [ip, hit] of hits) if (hit.resetAt <= time) hits.delete(ip);
    nextSweep = time + windowMs;
  }

  return function limiter(req, res, next) {
    const time = now();
    sweep(time);
    let hit = hits.get(req.ip);
    if (!hit || hit.resetAt <= time) {
      hit = { count: 0, resetAt: time + windowMs };
      hits.set(req.ip, hit);
    }
    hit.count++;
    if (hit.count > max) {
      res.set('Retry-After', String(Math.ceil((hit.resetAt - time) / 1000)));
      if (onLimit) return onLimit(req, res);
      return res.status(429).send('Too many attempts. Please wait a few minutes and try again.');
    }
    next();
  };
}
