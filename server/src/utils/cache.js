import { currentTenant } from '../db/index.js';
import { localParts } from './tz.js';

/**
 * Response cache for read-heavy endpoints (dashboards, lists, reports).
 *
 * It can never serve stale data after a write: every entry remembers the "version" of the school database it was built from,
 * and the version changes the moment ANY connection commits something:
 *   - total_changes()   moves when THIS process writes
 *   - PRAGMA data_version moves when ANOTHER process writes (so it stays correct with several workers behind a load balancer)
 * On top of that each entry has a short TTL, because some answers also depend on the clock ("today", "this month").
 * Entries are per school, per signed-in user (or per role / per school for shared data) and per URL, so nobody can see another
 * person's answer. Responses are kept as ready-made JSON strings, so a hit costs almost nothing.
 */
const store = new Map();                 // key -> { v, exp, body }
const MAX_ENTRIES = Number(process.env.CACHE_MAX_ENTRIES || 3000);
const MAX_BYTES = Number(process.env.CACHE_MAX_MB || 48) * 1024 * 1024;    // total memory the cache may use
const MAX_BODY = 4 * 1024 * 1024;        // never cache a single response bigger than this
let bytes = 0;
export const stats = { hits: 0, misses: 0, stores: 0 };

function versionOf(t) {
  if (!t._ver) {
    t._ver = { dv: t.db.prepare('PRAGMA data_version'), tc: t.db.prepare('SELECT total_changes() AS c') };
  }
  return `${t._ver.dv.pluck().get()}.${t._ver.tc.get().c}`;
}

function drop(key) { const e = store.get(key); if (e) { bytes -= e.body.length; store.delete(key); } }
function remember(key, v, ttlMs, body) {
  drop(key);
  for (const k of store.keys()) {                       // evict the oldest entries (Map keeps insertion order) until there is room
    if (store.size < MAX_ENTRIES && bytes + body.length <= MAX_BYTES) break;
    drop(k);
  }
  store.set(key, { v, exp: Date.now() + ttlMs, body });
  bytes += body.length; stats.stores++;
}

/**
 * Express middleware (use it AFTER authenticate on GET routes).
 * @param ttl    seconds an answer may be reused (it is also dropped as soon as the database changes)
 * @param scope  'user' (default: private to the signed-in user), 'role' (same answer for everyone with that role + branch), 'school'
 */
export function cached({ ttl = 20, scope = 'user' } = {}) {
  return (req, res, next) => {
    if (req.method !== 'GET' || req.query.format === 'csv' || req.query.nocache !== undefined) return next();
    const t = currentTenant();
    const who = scope === 'school' ? '*' : scope === 'role' ? `r:${req.user?.role}` : `u:${req.user?.id}`;
    const key = `${t.code}|${who}|${req.branchId ?? ''}|${localParts().date}|${req.originalUrl}`;
    const v = versionOf(t);
    const hit = store.get(key);
    if (hit && hit.exp <= Date.now()) drop(key);
    if (hit && hit.v === v && hit.exp > Date.now()) {
      stats.hits++;
      res.set('X-Cache', 'HIT');
      return res.type('application/json').send(hit.body);
    }
    stats.misses++;
    res.set('X-Cache', 'MISS');
    const json = res.json.bind(res);
    res.json = (obj) => {
      const body = JSON.stringify(obj);
      if (res.statusCode === 200 && body.length <= MAX_BODY && versionOf(t) === v) remember(key, v, ttl * 1000, body);   // a handler that wrote while answering is not cached
      return res.type('application/json').send(body);
    };
    return next();
  };
}

/** Light-weight TTL memo for data that is not tied to one school database (e.g. the public school list). */
export function memo(ttlSeconds, fn) {
  let at = 0, val;
  const f = (...args) => { if (Date.now() - at > ttlSeconds * 1000) { val = fn(...args); at = Date.now(); } return val; };
  f.clear = () => { at = 0; };
  return f;
}

export const clearCache = () => { store.clear(); bytes = 0; };
export const cacheSize = () => store.size;
