import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { ah, bad, notFound, conflict, str, oneOf, num, date, today, flag, int } from '../utils/http.js';
import { config } from '../config.js';
import { CATALOG, KEYS, clearFeatureCache, enabledKeys } from '../utils/features.js';
import { saveBroadcastMedia, broadcastFile, activeSql, MEDIA_LIMITS } from '../utils/broadcast.js';
import { authenticatePlatform, signToken } from '../middleware/auth.js';
import { get, run, getSetting, setSetting } from '../db/index.js';
import { createSchool, listSchoolRows, platform, tenantFor, withSchool, renameSchoolInRegistry, forgetSchoolRow } from '../db/tenants.js';
import { branding } from '../utils/brand.js';

/** Group console: create schools, suspend them, and step into one of them as its administrator. */
const r = Router();
r.use(authenticatePlatform);

const tempPassword = () => crypto.randomBytes(6).toString('base64url').slice(0, 9) + '#7';
const month = () => new Date().toISOString().slice(0, 7);

function summary(row) {
  const base = { id: row.id, code: row.code, name: row.name, status: row.status, created_at: row.created_at, features_on: enabledKeys(row.code).size, features_total: KEYS.length };
  if (row.status !== 'active') return { ...base, logo_url: null };
  return withSchool(row.code, () => ({
    ...base, name: getSetting('school_name', row.name), logo_url: branding().logo_url,
    students: get("SELECT COUNT(*) n FROM students WHERE status = 'active'").n,
    staff: get("SELECT COUNT(*) n FROM employees WHERE status = 'active'").n,
    branches: get("SELECT COUNT(*) n FROM branches WHERE status = 'active'").n,
    collected_month: get("SELECT COALESCE(SUM(amount),0) t FROM payments WHERE status = 'success' AND substr(paid_at,1,7) = ?", month()).t,
    outstanding: get("SELECT COALESCE(SUM(balance),0) t FROM v_invoice_balance WHERE status IN ('unpaid','partial')").t,
    admin_email: get("SELECT email FROM users WHERE role = 'admin' AND status = 'active' ORDER BY id LIMIT 1")?.email || null,
  }));
}

r.get('/schools', ah((_req, res) => {
  const rows = listSchoolRows().map(summary);
  res.json({ rows, totals: rows.reduce((a, s) => ({ schools: a.schools + 1, students: a.students + (s.students || 0), staff: a.staff + (s.staff || 0), collected_month: a.collected_month + (s.collected_month || 0), outstanding: a.outstanding + (s.outstanding || 0) }), { schools: 0, students: 0, staff: 0, collected_month: 0, outstanding: 0 }) });
}));

r.post('/schools', ah(async (req, res) => {
  const b = req.body;
  const email = str(b.admin_email, 'Administrator e-mail', { max: 120 });
  if (!/^\S+@\S+\.\S+$/.test(email)) throw bad('Administrator e-mail is not valid');
  const password = str(b.admin_password, 'Administrator password', { required: false, min: 8, max: 100 }) || tempPassword();
  const out = await createSchool({ code: str(b.code, 'School code', { max: 30 }), name: str(b.name, 'School name', { max: 120 }), adminName: str(b.admin_name, 'Administrator name', { required: false, max: 100 }) || 'School Admin',
    adminEmail: email, adminPassword: password, address: str(b.address, 'Address', { required: false, max: 300 }) || '', phone: str(b.phone, 'Phone', { required: false, max: 30 }) || '' });
  res.status(201).json({ ...out, admin_login: email, temp_password: password, note: 'The administrator must change this password at first sign-in.' });
}));

r.put('/schools/:code', ah((req, res) => {
  const row = platform().prepare('SELECT * FROM schools WHERE code = ?').get(String(req.params.code).toLowerCase()); if (!row) throw notFound('School not found');
  if (req.body.status !== undefined) {
    const status = oneOf(req.body.status, ['active', 'suspended'], 'status');
    if (status === 'suspended' && platform().prepare("SELECT COUNT(*) n FROM schools WHERE status = 'active' AND id <> ?").get(row.id).n === 0) throw conflict('At least one school must stay active');
    platform().prepare('UPDATE schools SET status = ? WHERE id = ?').run(status, row.id); forgetSchoolRow();
  }
  if (req.body.name !== undefined) {
    const name = str(req.body.name, 'School name', { max: 120 });
    renameSchoolInRegistry(row.code, name);
    if (row.status === 'active') withSchool(row.code, () => setSetting('school_name', name));
  }
  res.json({ ok: true });
}));

// Step into a school as its administrator (4 hour session, recorded in that school's audit trail).
r.post('/schools/:code/enter', ah((req, res) => {
  const t = tenantFor(req.params.code); if (!t) throw notFound('School not found or suspended');
  const out = withSchool(t.code, () => {
    const adm = get("SELECT * FROM users WHERE role = 'admin' AND status = 'active' ORDER BY id LIMIT 1"); if (!adm) throw conflict('This school has no active administrator');
    run('INSERT INTO audit_log(user_id, user_name, action, entity, entity_id, details, ip) VALUES (?,?,?,?,?,?,?)', adm.id, `${req.user.name} (group owner)`, 'group_owner_entered', 'school', t.code, null, req.ip);
    return { token: signToken(adm, t, { imp: req.user.id }, '4h'), user: { id: adm.id, name: adm.name, email: adm.email, role: 'admin', status: 'active', must_change_password: false }, school: { code: t.code, name: getSetting('school_name', t.name) } };
  });
  res.json(out);
}));

// Forgotten school-admin password: issue a new temporary one.
r.post('/schools/:code/reset-admin', ah((req, res) => {
  const t = tenantFor(req.params.code); if (!t) throw notFound('School not found or suspended');
  const out = withSchool(t.code, () => {
    const adm = get("SELECT * FROM users WHERE role = 'admin' AND status = 'active' ORDER BY id LIMIT 1"); if (!adm) throw conflict('This school has no active administrator');
    const pwd = tempPassword();
    run('UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1 WHERE id = ?', bcrypt.hashSync(pwd, 10), adm.id);
    return { login: adm.email || adm.mobile, temp_password: pwd };
  });
  res.json(out);
}));

// =====================================================================================================================
// Features: which screens each school's application shows.
// =====================================================================================================================
r.get('/features', (_req, res) => res.json({ catalog: CATALOG.map(({ key, label, group, desc }) => ({ key, label, group, desc })) }));
r.get('/schools/:code/features', ah((req, res) => {
  const row = platform().prepare('SELECT code, name FROM schools WHERE code = ?').get(String(req.params.code).toLowerCase()); if (!row) throw notFound('School not found');
  res.json({ code: row.code, name: row.name, enabled: KEYS.filter((k) => enabledKeys(row.code).has(k)) });
}));
r.put('/schools/:code/features', ah((req, res) => {
  const row = platform().prepare('SELECT id, code FROM schools WHERE code = ?').get(String(req.params.code).toLowerCase()); if (!row) throw notFound('School not found');
  if (!Array.isArray(req.body.enabled)) throw bad('Send the list of enabled features');
  const bogus = req.body.enabled.filter((k) => !KEYS.includes(k)); if (bogus.length) throw bad(`Unknown feature: ${bogus[0]}`);
  const list = KEYS.filter((k) => req.body.enabled.includes(k));
  platform().prepare('UPDATE schools SET features = ? WHERE id = ?').run(list.length === KEYS.length ? null : JSON.stringify(list), row.id);
  clearFeatureCache();
  res.json({ code: row.code, enabled: list });
}));

// =====================================================================================================================
// Costs: what running each school costs, and who pays (VIDYORA or the school).
// =====================================================================================================================
export const COST_CATEGORIES = ['server', 'storage', 'sms', 'email', 'face_service', 'support', 'development', 'other'];
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const schoolCodeOrNull = (v) => { if (v === undefined || v === null || v === '' || v === 'shared') return null; const c = String(v).toLowerCase(); if (!platform().prepare('SELECT 1 FROM schools WHERE code = ?').get(c)) throw bad('School does not exist'); return c; };

r.get('/costs', ah((req, res) => {
  const where = ['1=1']; const p = [];
  if (req.query.school) { if (req.query.school === 'shared') where.push('school_code IS NULL'); else { where.push('school_code = ?'); p.push(String(req.query.school).toLowerCase()); } }
  if (req.query.from) { where.push('expense_date >= ?'); p.push(date(req.query.from, 'from')); }
  if (req.query.to) { where.push('expense_date <= ?'); p.push(date(req.query.to, 'to')); }
  if (req.query.category) { where.push('category = ?'); p.push(String(req.query.category)); }
  if (req.query.borne_by) { where.push('borne_by = ?'); p.push(String(req.query.borne_by)); }
  const rows = platform().prepare(`SELECT * FROM platform_expenses WHERE ${where.join(' AND ')} ORDER BY expense_date DESC, id DESC LIMIT 1000`).all(...p);
  const names = Object.fromEntries(listSchoolRows().map((s) => [s.code, s.name]));
  const per = {};
  for (const x of rows) { const k = x.school_code || 'shared'; per[k] = per[k] || { school_code: x.school_code, school: x.school_code ? names[x.school_code] || x.school_code : 'Shared (not assigned)', vidyora: 0, school_pays: 0, total: 0 }; per[k][x.borne_by === 'school' ? 'school_pays' : 'vidyora'] += x.amount; per[k].total += x.amount; }
  const bySchool = Object.values(per).map((s) => ({ ...s, vidyora: r2(s.vidyora), school_pays: r2(s.school_pays), total: r2(s.total) })).sort((a, b) => b.total - a.total);
  const byCat = {}; for (const x of rows) byCat[x.category] = r2((byCat[x.category] || 0) + x.amount);
  const totals = { vidyora: r2(rows.filter((x) => x.borne_by === 'vidyora').reduce((a, x) => a + x.amount, 0)), school_pays: r2(rows.filter((x) => x.borne_by === 'school').reduce((a, x) => a + x.amount, 0)) };
  if (req.query.format === 'csv') {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['date,school,category,description,amount,borne_by', ...rows.map((x) => [x.expense_date, x.school_code ? names[x.school_code] || x.school_code : 'Shared', x.category, x.description, x.amount, x.borne_by].map(esc).join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="vidyora-costs.csv"'); return res.send(csv);
  }
  res.json({ rows: rows.map((x) => ({ ...x, school_name: x.school_code ? names[x.school_code] || x.school_code : null })), by_school: bySchool, by_category: byCat, totals: { ...totals, total: r2(totals.vidyora + totals.school_pays) }, categories: COST_CATEGORIES });
}));

r.post('/costs', ah((req, res) => {
  const b = req.body;
  const amount = num(b.amount, 'Amount', { min: 0.01, max: 1e9 });
  const category = oneOf(b.category, COST_CATEGORIES, 'Category');
  const borne = oneOf(b.borne_by || 'vidyora', ['vidyora', 'school'], 'Paid by');
  const d = date(b.expense_date || today(), 'Date');
  const desc = str(b.description, 'Description', { required: false, max: 300 }) || null;
  const vis = b.visible_to_school === undefined ? 1 : flag(b.visible_to_school);
  const ids = [];
  if (b.split_equally) {            // a shared bill (for example the server) divided over every active school
    const schools = listSchoolRows().filter((s) => s.status === 'active'); if (!schools.length) throw bad('There is no active school to split the cost over');
    const cents = Math.round(amount * 100); const each = Math.floor(cents / schools.length); let rest = cents - each * schools.length;
    for (const s of schools) { const share = (each + (rest-- > 0 ? 1 : 0)) / 100; ids.push(platform().prepare('INSERT INTO platform_expenses(school_code, expense_date, category, description, amount, borne_by, visible_to_school, created_by) VALUES (?,?,?,?,?,?,?,?)').run(s.code, d, category, desc ? `${desc} (share of ${amount})` : `Share of ${amount}`, share, borne, vis, req.user.name).lastInsertRowid); }
  } else ids.push(platform().prepare('INSERT INTO platform_expenses(school_code, expense_date, category, description, amount, borne_by, visible_to_school, created_by) VALUES (?,?,?,?,?,?,?,?)').run(schoolCodeOrNull(b.school_code), d, category, desc, r2(amount), borne, vis, req.user.name).lastInsertRowid);
  res.status(201).json({ ok: true, ids });
}));
r.put('/costs/:id', ah((req, res) => {
  const x = platform().prepare('SELECT * FROM platform_expenses WHERE id = ?').get(req.params.id); if (!x) throw notFound('Cost entry not found');
  const b = req.body;
  platform().prepare('UPDATE platform_expenses SET school_code = ?, expense_date = ?, category = ?, description = ?, amount = ?, borne_by = ?, visible_to_school = ? WHERE id = ?').run(
    b.school_code === undefined ? x.school_code : schoolCodeOrNull(b.school_code), b.expense_date === undefined ? x.expense_date : date(b.expense_date, 'Date'), b.category === undefined ? x.category : oneOf(b.category, COST_CATEGORIES, 'Category'),
    b.description === undefined ? x.description : str(b.description, 'Description', { required: false, max: 300 }) || null, b.amount === undefined ? x.amount : r2(num(b.amount, 'Amount', { min: 0.01, max: 1e9 })),
    b.borne_by === undefined ? x.borne_by : oneOf(b.borne_by, ['vidyora', 'school'], 'Paid by'), b.visible_to_school === undefined ? x.visible_to_school : flag(b.visible_to_school), x.id);
  res.json({ ok: true });
}));
r.delete('/costs/:id', ah((req, res) => { const n = platform().prepare('DELETE FROM platform_expenses WHERE id = ?').run(req.params.id).changes; if (!n) throw notFound('Cost entry not found'); res.json({ ok: true }); }));

// =====================================================================================================================
// Announcements shown across schools for a limited time: flyers (image), short videos and important notices.
// =====================================================================================================================
const mem = multer({ storage: multer.memoryStorage(), limits: { fileSize: MEDIA_LIMITS.video, files: 1 } });
const mediaUpload = (req, res, next) => mem.single('media')(req, res, (e) => (e ? next(bad(e.code === 'LIMIT_FILE_SIZE' ? 'The file is too large (videos up to 12 MB, flyers up to 3 MB)' : 'Could not read the upload')) : next()));
const bcRow = (x) => {
  const targets = x.all_schools ? 'all' : platform().prepare('SELECT school_code FROM broadcast_schools WHERE broadcast_id = ?').all(x.id).map((t) => t.school_code);
  const live = x.status === 'active' && x.expires_at > new Date().toISOString().slice(0, 19).replace('T', ' ');
  return { id: x.id, kind: x.kind, title: x.title, body: x.body, priority: x.priority, has_media: !!x.media_path, media_mime: x.media_mime, media_seconds: x.media_seconds, schools: targets, status: x.status === 'withdrawn' ? 'withdrawn' : live ? 'live' : 'expired', created_at: x.created_at, expires_at: x.expires_at, created_by: x.created_by };
};
r.get('/broadcasts', ah((_req, res) => res.json({ rows: platform().prepare('SELECT * FROM broadcasts ORDER BY id DESC LIMIT 100').all().map(bcRow), limits: MEDIA_LIMITS })));
r.post('/broadcasts', mediaUpload, ah((req, res) => {
  const b = req.body;
  const kind = oneOf(b.kind, ['flyer', 'video', 'notice'], 'Type');
  const title = str(b.title, 'Title', { max: 120 }); const body = str(b.body, 'Text', { required: kind === 'notice', max: 1500 }) || null;
  const priority = oneOf(b.priority || 'normal', ['normal', 'important'], 'Priority');
  const hours = int(b.hours ?? 24, 'Show for (hours)', { min: 1, max: 72 });
  const all = b.schools === undefined || b.schools === 'all' || b.schools === '';
  const codes = all ? [] : [...new Set(String(b.schools).split(',').map((c) => c.trim().toLowerCase()).filter(Boolean))];
  if (!all) { if (!codes.length) throw bad('Choose at least one school'); const bad1 = codes.find((c) => !platform().prepare('SELECT 1 FROM schools WHERE code = ?').get(c)); if (bad1) throw bad(`School "${bad1}" does not exist`); }
  let media = null;
  if (kind !== 'notice') { if (!req.file) throw bad(kind === 'video' ? 'Choose a short video (5-10 seconds)' : 'Choose the flyer image'); media = saveBroadcastMedia(kind, req.file.buffer, b.media_seconds); }
  else if (req.file) throw bad('A notice has no attachment. Choose "Flyer" or "Video" to share a file.');
  const id = platform().prepare("INSERT INTO broadcasts(kind, title, body, priority, media_path, media_mime, media_seconds, all_schools, created_by, expires_at) VALUES (?,?,?,?,?,?,?,?,?, datetime('now', ?))")
    .run(kind, title, body, priority, media?.rel || null, media?.mime || null, media?.seconds ?? null, all ? 1 : 0, req.user.name, `+${hours} hours`).lastInsertRowid;
  for (const c of codes) platform().prepare('INSERT INTO broadcast_schools(broadcast_id, school_code) VALUES (?,?)').run(id, c);
  res.status(201).json(bcRow(platform().prepare('SELECT * FROM broadcasts WHERE id = ?').get(id)));
}));
r.post('/broadcasts/:id/withdraw', ah((req, res) => { const n = platform().prepare("UPDATE broadcasts SET status = 'withdrawn' WHERE id = ?").run(req.params.id).changes; if (!n) throw notFound('Announcement not found'); res.json({ ok: true }); }));
r.get('/broadcasts/:id/media', ah((req, res) => {
  const x = platform().prepare('SELECT * FROM broadcasts WHERE id = ?').get(req.params.id); const f = x && broadcastFile(x); if (!f) throw notFound('No media');
  res.setHeader('Content-Type', x.media_mime); res.setHeader('X-Content-Type-Options', 'nosniff'); fs.createReadStream(f).pipe(res);
}));

// ------------------------------------------------------------- website enquiries (the public "Contact us" form)
r.get('/enquiries', ah((req, res) => {
  const status = req.query.status ? oneOf(req.query.status, ['new', 'contacted', 'closed', 'spam'], 'status') : null;
  const rows = platform().prepare(`SELECT id, name, email, phone, organisation, role, students, topic, message, status, emailed, created_at FROM contact_messages ${status ? 'WHERE status = ?' : "WHERE status <> 'spam'"} ORDER BY id DESC LIMIT 300`).all(...(status ? [status] : []));
  res.json({ rows, new_count: platform().prepare("SELECT COUNT(*) n FROM contact_messages WHERE status = 'new'").get().n });
}));
r.post('/enquiries/:id', ah((req, res) => {
  const status = oneOf(req.body.status, ['new', 'contacted', 'closed', 'spam'], 'status');
  const info = platform().prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(status, Number(req.params.id));
  if (!info.changes) throw notFound('Enquiry not found');
  res.json({ ok: true });
}));

export default r;
