import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { openDatabase, makeTenant, getDefaultTenant, runInTenant } from './index.js';
import { migrate } from './migrate.js';

/**
 * The group registry ("platform.db"): which schools exist, and the group-level owner accounts (super admins).
 * Everything a school owns (students, fees, staff ...) lives in that school's own database file.
 */
export const CODE_RE = /^[a-z0-9][a-z0-9-]{1,29}$/;
let platformDb = null;

export function platform() {
  if (platformDb) return platformDb;
  platformDb = openDatabase(config.platformDbPath);
  platformDb.exec(`
    CREATE TABLE IF NOT EXISTS schools (
      id INTEGER PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      db_file TEXT,                                   -- relative to the schools folder; NULL = the default school's database
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS platform_admins (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      token_version INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
  // ---- group-owner tables (added after the first release, so every statement is safe to run again) ----
  if (!platformDb.prepare('PRAGMA table_info(schools)').all().some((c) => c.name === 'features')) platformDb.exec('ALTER TABLE schools ADD COLUMN features TEXT');   // JSON list of switched-on features; NULL = all
  platformDb.exec(`
    CREATE TABLE IF NOT EXISTS platform_expenses (
      id INTEGER PRIMARY KEY,
      school_code TEXT,                                 -- NULL = shared / not assigned to one school
      expense_date TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT,
      amount REAL NOT NULL CHECK (amount >= 0),
      borne_by TEXT NOT NULL DEFAULT 'vidyora' CHECK (borne_by IN ('vidyora','school')),
      visible_to_school INTEGER NOT NULL DEFAULT 1,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS ix_pexp_school ON platform_expenses(school_code, expense_date);
    CREATE TABLE IF NOT EXISTS broadcasts (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('flyer','video','notice')),
      title TEXT NOT NULL,
      body TEXT,
      priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','important')),
      media_path TEXT,
      media_mime TEXT,
      media_seconds INTEGER,
      all_schools INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','withdrawn')),
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS broadcast_schools (
      broadcast_id INTEGER NOT NULL REFERENCES broadcasts(id) ON DELETE CASCADE,
      school_code TEXT NOT NULL,
      PRIMARY KEY (broadcast_id, school_code)
    );`);
  platformDb.exec(`
    CREATE TABLE IF NOT EXISTS contact_messages (          -- "Contact us" / "Book a demo" enquiries from the public website
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      organisation TEXT,
      role TEXT,
      students TEXT,
      topic TEXT NOT NULL DEFAULT 'demo',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','closed','spam')),
      ip TEXT,
      user_agent TEXT,
      emailed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS ix_contact_status ON contact_messages(status, id DESC);`);
  if (!platformDb.prepare('SELECT 1 FROM schools WHERE code = ?').get(config.defaultSchoolCode)) {
    platformDb.prepare('INSERT INTO schools(code, name, db_file) VALUES (?, ?, NULL)').run(config.defaultSchoolCode, 'My School');
  }
  if (config.platformAdmin.email && config.platformAdmin.password) {
    ensurePlatformAdmin({ email: config.platformAdmin.email, password: config.platformAdmin.password, name: 'Group Owner' });
  }
  return platformDb;
}

export function ensurePlatformAdmin({ email, password, name = 'Group Owner' }) {
  const p = platform();
  const ex = p.prepare('SELECT * FROM platform_admins WHERE email = ?').get(email);
  if (ex) return ex;
  const id = p.prepare('INSERT INTO platform_admins(name, email, password_hash) VALUES (?,?,?)').run(name, email, bcrypt.hashSync(password, 10)).lastInsertRowid;
  return p.prepare('SELECT * FROM platform_admins WHERE id = ?').get(id);
}

// ------------------------------------------------------------------ opening schools
const open = new Map();   // code -> tenant

// The registry row is read on every request, so the statement is prepared once and the answer is reused for 2 seconds
// (a suspended school is locked out within 2 s, even when several worker processes are running).
let rowStmt = null; const rowCache = new Map();
function schoolRow(code) {
  const c = String(code || '').toLowerCase(); const now = Date.now(); const hit = rowCache.get(c);
  if (hit && now - hit.at < 2000) return hit.row;
  rowStmt ||= platform().prepare('SELECT * FROM schools WHERE code = ?');
  const row = rowStmt.get(c);
  if (rowCache.size > 500) rowCache.clear();
  rowCache.set(c, { row, at: now });
  return row;
}
const changeListeners = new Set();
/** Run fn whenever the list of schools (or one school's status) changes in this process. */
export const onSchoolsChanged = (fn) => { changeListeners.add(fn); };
export const forgetSchoolRow = (code) => { for (const fn of changeListeners) fn(); return code ? rowCache.delete(String(code).toLowerCase()) : rowCache.clear(); };

/** The tenant for a school code, or null when the school does not exist / is suspended. Databases are migrated on first open. */
// A process keeps one open SQLite connection per school it has served. With thousands of schools that would exhaust file handles
// and memory, so connections idle for over a minute are closed once more than MAX_OPEN_SCHOOLS (default 150) are open.
const MAX_OPEN = Number(process.env.MAX_OPEN_SCHOOLS || 150);
function evictIdle() {
  if (open.size < MAX_OPEN) return;
  const cutoff = Date.now() - 60_000;
  for (const [code, t] of [...open].sort((a, b) => (a[1].lastUsed || 0) - (b[1].lastUsed || 0))) {
    if (open.size < MAX_OPEN * 0.8) break;
    if (code === config.defaultSchoolCode || (t.lastUsed || 0) > cutoff) continue;
    try { t.db.close(); } catch { /* already closed */ }
    open.delete(code);
  }
}
export function tenantFor(code, { allowSuspended = false } = {}) {
  const c = String(code || '').toLowerCase();
  if (open.has(c)) { const row = schoolRow(c); if (!(row && (allowSuspended || row.status === 'active'))) return null; const t = open.get(c); t.lastUsed = Date.now(); return t; }
  const row = schoolRow(c);
  if (!row || (row.status !== 'active' && !allowSuspended)) return null;
  const isDefault = c === config.defaultSchoolCode;
  const t = isDefault ? getDefaultTenant()
    : makeTenant({ id: row.id, code: c, name: row.name, file: config.dbPath === ':memory:' ? ':memory:' : path.join(config.schoolsDir, row.db_file || `${c}.db`) });
  t.id = row.id; t.name = row.name;
  migrate({ quiet: true, database: t.db });
  evictIdle();
  t.lastUsed = Date.now();
  open.set(c, t);
  return t;
}

export const listSchoolRows = () => platform().prepare('SELECT * FROM schools ORDER BY id').all();
export const activeSchoolCount = () => platform().prepare("SELECT COUNT(*) n FROM schools WHERE status = 'active'").get().n;
export const onlyActiveSchoolCode = () => { const r = platform().prepare("SELECT code FROM schools WHERE status = 'active' LIMIT 2").all(); return r.length === 1 ? r[0].code : null; };
export const allTenants = () => listSchoolRows().filter((s) => s.status === 'active').map((s) => tenantFor(s.code)).filter(Boolean);
export function migrateAllSchools() { for (const t of allTenants()) console.log(`school "${t.code}" is up to date`); }

/** Run fn inside a school's context (used by the group console and the scheduler). */
export function withSchool(code, fn, opts) {
  const t = tenantFor(code, opts);
  if (!t) return null;
  return runInTenant(t, () => fn(t));
}

export function renameSchoolInRegistry(code, name) {
  platform().prepare('UPDATE schools SET name = ? WHERE code = ?').run(name, String(code).toLowerCase()); forgetSchoolRow();
  const t = open.get(String(code).toLowerCase()); if (t) t.name = name;
}

/**
 * Create a new school: registry row + its own database, migrated and bootstrapped with settings, periods, an ID-card template
 * and an administrator login. Returns the school and (when no password was given) a generated temporary password.
 */
export async function createSchool({ code, name, adminName, adminEmail, adminPassword, address = '', phone = '' }) {
  const { bootstrapSchool } = await import('./bootstrap.js');
  const c = String(code || '').trim().toLowerCase();
  if (!CODE_RE.test(c)) throw Object.assign(new Error('School code must be 2-30 letters, digits or dashes (e.g. "bsem")'), { status: 400 });
  if (schoolRow(c)) throw Object.assign(new Error('A school with this code already exists'), { status: 409 });
  const file = `${c}.db`;
  const id = platform().prepare('INSERT INTO schools(code, name, db_file) VALUES (?,?,?)').run(c, name, file).lastInsertRowid; forgetSchoolRow();
  try {
    const t = tenantFor(c);
    runInTenant(t, () => bootstrapSchool({ schoolName: name, adminName, adminEmail, adminPassword, address, phone }));
    return { id, code: c, name };
  } catch (e) {
    platform().prepare('DELETE FROM schools WHERE id = ?').run(id); forgetSchoolRow();
    const t = open.get(c); if (t) { try { t.db.close(); } catch { /* ignore */ } open.delete(c); }
    if (config.dbPath !== ':memory:') for (const ext of ['', '-wal', '-shm']) fs.rmSync(path.join(config.schoolsDir, file) + ext, { force: true });
    throw e;
  }
}
