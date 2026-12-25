/**
 * Small fixed-window rate limiter (no dependencies). One counter per key; keys expire by themselves.
 * Counters live in this process only, so with N workers the real ceiling is about N x max - fine for abuse protection.
 *   app.use('/api/auth', rateLimit({ windowMs: 60_000, max: 120, name: 'auth' }))
 * Behind a proxy set TRUST_PROXY so req.ip is the visitor, not the proxy. RATE_LIMIT=off switches every limiter off (load tests only).
 */
export function rateLimit({ windowMs = 60_000, max = 100, name = 'rl', key = (req) => req.ip, message = 'Too many requests. Please slow down and try again shortly.' } = {}) {
  if (process.env.RATE_LIMIT === 'off') return (_req, _res, next) => next();   // for load tests only
  const hits = new Map();
  const sweep = setInterval(() => { const now = Date.now(); for (const [k, e] of hits) if (e.reset <= now) hits.delete(k); }, Math.max(windowMs, 30_000));
  sweep.unref();
  return (req, res, next) => {
    const k = `${name}:${key(req)}`; const now = Date.now();
    let e = hits.get(k);
    if (!e || e.reset <= now) { e = { n: 0, reset: now + windowMs }; hits.set(k, e); }
    e.n++;
    res.set('RateLimit-Limit', String(max)); res.set('RateLimit-Remaining', String(Math.max(0, max - e.n)));
    if (e.n > max) {
      res.set('Retry-After', String(Math.ceil((e.reset - now) / 1000)));
      return res.status(429).json({ error: message });
    }
    return next();
  };
}
