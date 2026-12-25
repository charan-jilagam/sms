import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './index.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/** Applies every pending migration to the CURRENT school's database (or to `database` when given). */
export function migrate({ quiet = false, database = null } = {}) {
  const d = database || db;
  d.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  const done = new Set(d.prepare('SELECT name FROM schema_migrations').all().map((r) => r.name));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  let n = 0;
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    // A file that starts with "-- @no-fk" rebuilds tables, which SQLite only allows safely with foreign keys switched off.
    const noFk = /^--\s*@no-fk/m.test(sql.slice(0, 200));
    if (noFk) d.pragma('foreign_keys = OFF');
    d.exec('BEGIN IMMEDIATE');           // takes the write lock first, so two worker processes starting together cannot both apply the same file
    try {
      if (d.prepare('SELECT 1 FROM schema_migrations WHERE name = ?').get(f)) { d.exec('ROLLBACK'); continue; }   // another process got there first
      d.exec(sql);
      if (noFk && d.pragma('foreign_key_check').length) throw new Error('foreign key check failed after the table rebuild');
      d.prepare('INSERT INTO schema_migrations(name) VALUES (?)').run(f);
      d.exec('COMMIT');
    } catch (e) {
      d.exec('ROLLBACK');
      throw new Error(`Migration ${f} failed: ${e.message}`);
    } finally {
      if (noFk) d.pragma('foreign_keys = ON');
    }
    n++;
    if (!quiet) console.log('applied migration', f);
  }
  if (!quiet && !n) console.log('database is up to date');
  return n;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { migrateAllSchools } = await import('./tenants.js');
  migrateAllSchools();
}
