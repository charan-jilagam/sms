import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import Database from 'better-sqlite3';
import { config } from '../config.js';

/**
 * VIDYORA runs many schools from one process. Each school ("tenant") owns a separate SQLite database, so one school's
 * rows can never leak into another's. The tenant for the current request is carried in AsyncLocalStorage, which means
 * every existing helper below (get / all / run / tx / db) keeps working unchanged: it simply talks to "this school's" DB.
 * With no tenant in scope (scripts, tests, legacy tokens) the default school is used.
 */
const als = new AsyncLocalStorage();

export function openDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new Database(file);
  d.pragma('journal_mode = WAL');      // readers never block the writer
  d.pragma('synchronous = NORMAL');    // safe with WAL, much faster
  d.pragma('foreign_keys = ON');       // enforce relations
  d.pragma('busy_timeout = 5000');     // wait instead of failing on a locked DB
  d.pragma('temp_store = MEMORY');
  return d;
}

export function makeTenant({ id = null, code, name = code, file }) {
  return { id, code, name, file, db: openDatabase(file), cache: new Map() };
}

let defaultTenant = null;
export function getDefaultTenant() {
  if (!defaultTenant) defaultTenant = makeTenant({ id: 1, code: config.defaultSchoolCode, name: 'Default school', file: config.dbPath });
  return defaultTenant;
}
export const currentTenant = () => als.getStore() || getDefaultTenant();
export const runInTenant = (tenant, fn) => als.run(tenant, fn);

/** `db` always points at the current school's database (a thin proxy, so `db.transaction(...)` etc. just work). */
export const db = new Proxy({}, {
  get(_t, prop) { const d = currentTenant().db; const v = d[prop]; return typeof v === 'function' ? v.bind(d) : v; },
});

/** Run fn inside a transaction (BEGIN IMMEDIATE avoids upgrade deadlocks on writes). */
export function tx(fn) {
  return currentTenant().db.transaction(fn).immediate();
}

/** Prepared-statement cache (one per school) so hot queries are compiled once. */
export function q(sql) {
  const t = currentTenant();
  let st = t.cache.get(sql);
  if (!st) { st = t.db.prepare(sql); t.cache.set(sql, st); }
  return st;
}
// Slow-query log: any statement slower than SLOW_SQL_MS (default 250, 0 = off) is printed once with its text, so hot spots show up in production logs.
const SLOW = config.slowSqlMs;
const timed = (method) => (sql, ...p) => {
  const st = q(sql);
  if (!SLOW) return st[method](...p);
  const t0 = performance.now();
  try { return st[method](...p); } finally {
    const ms = performance.now() - t0;
    if (ms >= SLOW) console.warn(`[slow-sql] ${ms.toFixed(0)}ms ${sql.replace(/\s+/g, ' ').slice(0, 300)}`);
  }
};
export const all = timed('all');
export const get = timed('get');
export const run = timed('run');

/** Gap-free named sequence, must be called inside a transaction. */
export function nextSeq(name, prefix, pad = 4) {
  run('INSERT INTO counters(name, value) VALUES (?, 0) ON CONFLICT(name) DO NOTHING', name);
  run('UPDATE counters SET value = value + 1 WHERE name = ?', name);
  const { value } = get('SELECT value FROM counters WHERE name = ?', name);
  return `${prefix}-${String(value).padStart(pad, '0')}`;
}

export function getSetting(key, fallback = null) {
  const r = get('SELECT value FROM settings WHERE key = ?', key);
  return r ? r.value : fallback;
}
export function setSetting(key, value) {
  run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value));
}
export function delSetting(key) { run('DELETE FROM settings WHERE key = ?', key); }
