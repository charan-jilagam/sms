import { Router } from 'express';
import { flushOutbox, channels } from '../utils/dispatch.js';
import fs from 'node:fs';
import path from 'node:path';
import { get, all, run, db, getSetting, setSetting } from '../db/index.js';
import { ah, bad, notFound, str, int, num, flag, oneOf, paginate } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import { config } from '../config.js';
import { backupRoot } from '../utils/paths.js';
import { renameSchoolInRegistry, platform } from '../db/tenants.js';
import { viewFor } from '../utils/features.js';
import { branding, saveLogo, removeLogo, imageField } from '../utils/brand.js';
import { JOBS, runJob, jobStatus } from '../jobs/index.js';
import { cached } from '../utils/cache.js';

const r = Router();
r.use(authenticate);

// ---- which screens this school's plan includes (the group owner switches them on and off)
r.get('/features', ah((req, res) => res.json(viewFor(req.school))));

// ---- what VIDYORA has recorded against this school (the administrator sees it read-only)
r.get('/platform-charges', requireRole('admin'), ah((req, res) => {
  const rows = platform().prepare("SELECT id, expense_date, category, description, amount, borne_by FROM platform_expenses WHERE school_code = ? AND visible_to_school = 1 ORDER BY expense_date DESC, id DESC").all(req.school);
  const sum = (by) => Math.round(rows.filter((x) => x.borne_by === by).reduce((a, x) => a + x.amount, 0) * 100) / 100;
  const months = {}; for (const x of rows) { const m = x.expense_date.slice(0, 7); months[m] = months[m] || { month: m, school: 0, vidyora: 0 }; months[m][x.borne_by] += x.amount; }
  res.json({ rows, totals: { school_pays: sum('school'), vidyora_covers: sum('vidyora'), total: sum('school') + sum('vidyora') }, months: Object.values(months).sort((a, b) => b.month.localeCompare(a.month)).map((m) => ({ ...m, school: Math.round(m.school * 100) / 100, vidyora: Math.round(m.vidyora * 100) / 100 })) });
}));

// ---- settings
const KEYS = ['school_name', 'school_tagline', 'school_address', 'school_phone', 'school_email', 'principal_name', 'registration_no', 'website', 'brand_color', 'currency', 'academic_year',
  'late_fee_percent', 'reminder_days_before', 'fiscal_start_month', 'timezone', 'leave_year_start_month', 'late_marks_for_half_day'];
// Keys every signed-in user may read (the rest - and every "secret." key - is administrator-only).
const OPEN_KEYS = ['school_name', 'school_tagline', 'school_address', 'school_phone', 'school_email', 'principal_name', 'registration_no', 'website', 'brand_color', 'currency', 'academic_year', 'timezone'];
r.get('/settings', cached({ ttl: 30 }), ah((req, res) => {
  const rows = all("SELECT key, value FROM settings WHERE key NOT LIKE 'secret.%'").filter((x) => req.user.role === 'admin' || OPEN_KEYS.includes(x.key));
  const out = Object.fromEntries(rows.map((x) => [x.key, x.value]));
  const b = branding(); out.logo_url = b.logo_url; out.school_code = req.tenant.code;
  res.json(out);
}));
r.put('/settings', requireRole('admin'), ah((req, res) => {
  for (const k of KEYS) if (req.body[k] !== undefined) {
    if (['late_fee_percent', 'reminder_days_before', 'fiscal_start_month', 'leave_year_start_month', 'late_marks_for_half_day'].includes(k)) num(req.body[k], k, { min: 0, max: 100 });
    if (k === 'brand_color' && req.body[k] && !/^#[0-9a-fA-F]{6}$/.test(req.body[k])) throw bad('Brand colour must be a hex colour like #4f46e5');
    if (k === 'timezone' && req.body[k]) { try { new Intl.DateTimeFormat('en', { timeZone: req.body[k] }); } catch { throw bad('Unknown time zone (use e.g. Asia/Kolkata)'); } }
    if (k === 'school_name' && !String(req.body[k] || '').trim()) throw bad('School name is required');
    setSetting(k, str(req.body[k], k, { required: false, max: 200 }) ?? '');
  }
  if (req.body.school_name) renameSchoolInRegistry(req.tenant.code, String(req.body.school_name).trim());
  audit(req, 'update_settings', 'settings'); res.json({ ok: true });
}));

// ---- school logo (shown on the login page, ID cards, reports, receipts, letters)
r.post('/logo', requireRole('admin'), imageField('logo', 'Logo'), ah((req, res) => {
  if (!req.file) throw bad('Choose a logo image');
  saveLogo(req.file.buffer); audit(req, 'upload_logo', 'settings'); res.status(201).json({ logo_url: branding().logo_url });
}));
r.delete('/logo', requireRole('admin'), ah((req, res) => { removeLogo(); audit(req, 'remove_logo', 'settings'); res.json({ ok: true }); }));
r.get('/branding', ah((req, res) => {
  const { branch_id } = req.query; const b = branch_id ? get('SELECT * FROM branches WHERE id = ?', Number(branch_id)) : (req.branchId ? get('SELECT * FROM branches WHERE id = ?', req.branchId) : null);
  res.json(branding(b));
}));

// ---- ID card templates
r.get('/id-templates', ah((_req, res) => res.json({ rows: all('SELECT * FROM id_templates ORDER BY is_default DESC, id') })));
const color = (v, n) => { if (!/^#[0-9a-fA-F]{6}$/.test(String(v))) throw bad(`${n} must be a hex colour like #4f46e5`); return v; };
function tplBody(b) {
  return [str(b.name, 'Name', { max: 50 }), oneOf(b.orientation || 'portrait', ['portrait', 'landscape'], 'orientation'), color(b.primary_color || '#4f46e5', 'Primary colour'), color(b.accent_color || '#f59e0b', 'Accent colour'),
    flag(b.show_blood_group), flag(b.show_address), flag(b.show_guardian), str(b.footer_text, 'Footer', { required: false, max: 120 })];
}
r.post('/id-templates', requireRole('admin'), ah((req, res) => {
  const id = run('INSERT INTO id_templates(name, orientation, primary_color, accent_color, show_blood_group, show_address, show_guardian, footer_text) VALUES (?,?,?,?,?,?,?,?)', ...tplBody(req.body)).lastInsertRowid;
  if (flag(req.body.is_default)) run('UPDATE id_templates SET is_default = 1 WHERE id = ?', id);
  res.status(201).json({ id });
}));
r.put('/id-templates/:id', requireRole('admin'), ah((req, res) => {
  const ex = get('SELECT * FROM id_templates WHERE id = ?', req.params.id); if (!ex) throw notFound();
  run('UPDATE id_templates SET name=?, orientation=?, primary_color=?, accent_color=?, show_blood_group=?, show_address=?, show_guardian=?, footer_text=? WHERE id=?', ...tplBody({ ...ex, ...req.body }), ex.id);
  if (flag(req.body.is_default)) run('UPDATE id_templates SET is_default = 1 WHERE id = ?', ex.id);
  res.json({ ok: true });
}));
r.delete('/id-templates/:id', requireRole('admin'), ah((req, res) => {
  if (get('SELECT COUNT(*) n FROM id_templates').n <= 1) throw bad('Keep at least one template');
  run('DELETE FROM id_templates WHERE id = ?', req.params.id); res.json({ ok: true });
}));

// ---- audit trail
r.get('/audit', requireRole('admin'), cached({ ttl: 20 }), ah((req, res) => {
  const { limit, offset } = paginate(req, { max: 200, def: 50 });
  const where = []; const p = [];
  if (req.query.q) { where.push('(action LIKE ? OR user_name LIKE ? OR entity LIKE ? OR details LIKE ?)'); const l = `%${req.query.q}%`; p.push(l, l, l, l); }
  if (req.query.entity) { where.push('entity = ?'); p.push(req.query.entity); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  res.json({ rows: all(`SELECT * FROM audit_log ${w} ORDER BY id DESC LIMIT ? OFFSET ?`, ...p, limit, offset), total: get(`SELECT COUNT(*) n FROM audit_log ${w}`, ...p).n });
}));

// ---- scheduled jobs (cron)
r.get('/jobs', requireRole('admin'), ah((_req, res) => res.json({ rows: jobStatus(), cron_enabled: config.enableCron })));
r.post('/jobs/:name/run', requireRole('admin'), ah(async (req, res) => {
  if (!JOBS[req.params.name]) throw notFound('Unknown job');
  const out = await runJob(req.params.name, 'manual');
  audit(req, 'run_job', 'job', req.params.name); res.json(out);
}));
r.get('/channels', requireRole('admin'), ah((_req, res) => res.json(channels())));
r.post('/outbox/flush', requireRole('admin'), ah(async (_req, res) => res.json(await flushOutbox())));
r.get('/outbox', requireRole('admin'), ah((_req, res) => res.json({ rows: all('SELECT * FROM outbox ORDER BY id DESC LIMIT 100') })));

// ---- database backups
r.get('/backups', requireRole('admin'), ah((_req, res) => {
  const dir = backupRoot(); fs.mkdirSync(dir, { recursive: true });
  res.json({ rows: fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort().reverse().map((f) => ({ name: f, size: fs.statSync(path.join(dir, f)).size })) });
}));
r.post('/backups', requireRole('admin'), ah(async (req, res) => {
  const out = await runJob('db-backup', 'manual'); audit(req, 'backup_db', 'backup'); res.json(out);
}));
r.get('/backups/:name', requireRole('admin'), ah((req, res) => {
  const f = path.join(backupRoot(), path.basename(req.params.name));
  if (!f.endsWith('.db') || !fs.existsSync(f)) throw notFound(); res.download(f);
}));

export default r;
