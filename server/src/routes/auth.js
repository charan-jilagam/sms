import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { get, run, all, tx, runInTenant, getSetting } from '../db/index.js';
import { ah, bad, notFound, str, mobile as vMobile, oneOf, unauthorized, forbidden } from '../utils/http.js';
import { signToken, signPlatformToken, authenticate, authenticateAny } from '../middleware/auth.js';
import { platform, tenantFor, onlyActiveSchoolCode } from '../db/tenants.js';
import { publicTenant, schoolCodeOf } from '../middleware/tenant.js';
import { audit } from '../utils/audit.js';
import { notifyAdmins } from '../utils/notify.js';
import { queueEmail, passwordResetEmail, passwordChangedEmail } from '../utils/mail.js';
import { config } from '../config.js';
import { verifyPassword } from '../utils/password.js';

const r = Router();
export const tempPassword = () => crypto.randomBytes(6).toString('base64url').slice(0, 9) + '#7';

// naive in-memory throttle: 8 failures / 10 min per ip+identifier
const fails = new Map();
function throttled(key) {
  const now = Date.now(); const e = fails.get(key);
  if (!e || now - e.t > 600000) return false;
  return e.n >= 8;
}
const markFail = (key) => { const now = Date.now(); const e = fails.get(key); fails.set(key, !e || now - e.t > 600000 ? { n: 1, t: now } : { n: e.n + 1, t: e.t }); };

function findLoginUser(identifier) {
  const id = identifier.trim();
  let u = get('SELECT * FROM users WHERE email = ? COLLATE NOCASE', id) || get('SELECT * FROM users WHERE mobile = ?', id.replace(/[\s\-()]/g, ''));
  if (!u) { // students sign in with their admission number
    const s = get('SELECT user_id FROM students WHERE admission_no = ? COLLATE NOCASE', id);
    if (s?.user_id) u = get('SELECT * FROM users WHERE id = ?', s.user_id);
  }
  return u;
}

export const publicUser = (u) => ({
  id: u.id, name: u.name, email: u.email, mobile: u.mobile, role: u.role, status: u.status,
  must_change_password: !!u.must_change_password, branch_id: u.branch_id ?? null,
});
const schoolInfo = (t) => ({ code: t.code, name: getSetting('school_name', t.name) });
const tooMany = () => Object.assign(new Error('Too many attempts. Try again in a few minutes.'), { status: 429 });

/**
 * Sign in. `school` (the school code) picks the school; it can be left out when the installation has a single school.
 * Group owners sign in without a school and get a console token.
 */
r.post('/login', ah(async (req, res) => {
  const identifier = str(req.body.identifier, 'Email / mobile / admission no', { max: 120 });
  const password = str(req.body.password, 'Password', { max: 200 });
  const code = schoolCodeOf(req);
  const key = `${req.ip}|${code}|${identifier.toLowerCase()}`;
  if (throttled(key)) throw tooMany();
  if (!code || code === 'platform') {
    const pa = platform().prepare("SELECT * FROM platform_admins WHERE email = ? COLLATE NOCASE AND status = 'active'").get(identifier.trim());
    if (pa) {
      if (!(await verifyPassword(password, pa.password_hash))) { markFail(key); throw unauthorized('Invalid credentials'); }
      fails.delete(key);
      return res.json({ token: signPlatformToken(pa), user: { id: pa.id, name: pa.name, email: pa.email, role: 'superadmin', status: 'active', must_change_password: false } });
    }
    if (code === 'platform') { markFail(key); throw unauthorized('Invalid credentials'); }
  }
  const chosen = code || onlyActiveSchoolCode();
  if (!chosen) throw bad('Please choose your school');
  const tenant = tenantFor(chosen);
  if (!tenant) { markFail(key); throw unauthorized('Invalid credentials'); }
  const u = runInTenant(tenant, () => findLoginUser(identifier));
  // The slow bcrypt check runs on a worker thread so a burst of sign-ins cannot freeze every other request.
  if (!u || !(await verifyPassword(password, u.password_hash))) { markFail(key); throw unauthorized('Invalid credentials'); }
  return runInTenant(tenant, () => {
    if (u.status === 'pending') throw forbidden('Your account is awaiting admin approval.');
    if (u.status === 'rejected') throw forbidden('Your registration was not approved. Please contact the school.');
    if (u.status === 'inactive') throw forbidden('Your account is deactivated. Please contact the school office.');
    fails.delete(key);
    run("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", u.id);
    audit({ user: u, ip: req.ip }, 'login', 'user', u.id);
    res.json({ token: signToken(u, tenant), user: publicUser(u), school: schoolInfo(tenant) });
  });
}));

r.post('/register', publicTenant, ah((req, res) => {
  const b = req.body;
  const role = oneOf(b.role, ['parent', 'driver', 'teacher', 'finance'], 'role');
  const name = str(b.name, 'Name', { max: 100 });
  const email = str(b.email, 'Email', { required: false, max: 120 });
  const mob = vMobile(b.mobile);
  const password = str(b.password, 'Password', { min: 8, max: 100 });
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw bad('Email is not valid');
  const meta = role === 'parent' && Array.isArray(b.children)
    ? JSON.stringify(b.children.slice(0, 6).map((c) => ({ admission_no: String(c.admission_no || '').trim(), relation: String(c.relation || 'guardian').slice(0, 20) })))
    : null;
  const info = run(
    "INSERT INTO users(name, email, mobile, password_hash, role, status, meta) VALUES (?,?,?,?,?, 'pending', ?)",
    name, email, mob, bcrypt.hashSync(password, 10), role, meta,
  );
  notifyAdmins({ title: 'New account awaiting approval', body: `${name} registered as ${role}.`, kind: 'approval', link: '/approvals' });
  audit({ user: { id: info.lastInsertRowid, name }, ip: req.ip }, 'register', 'user', info.lastInsertRowid, { role });
  res.status(201).json({ message: 'Registration received. You can sign in once the school admin approves your account.' });
}));

r.get('/me', authenticateAny, ah((req, res) => {
  if (req.user.platform) return res.json({ user: { ...req.user, status: 'active', must_change_password: false }, unread: 0, school: null });
  const u = get('SELECT * FROM users WHERE id = ?', req.user.id);
  const unread = get('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND is_read = 0', u.id).n;
  res.json({ user: publicUser(u), unread, school: schoolInfo(req.tenant), impersonated: !!req.impersonatedBy });
}));

r.post('/change-password', authenticate, ah((req, res) => {
  const cur = str(req.body.current_password, 'Current password');
  const next = str(req.body.new_password, 'New password', { min: 8, max: 100 });
  const u = get('SELECT * FROM users WHERE id = ?', req.user.id);
  if (!bcrypt.compareSync(cur, u.password_hash)) throw bad('Current password is incorrect');
  if (cur === next) throw bad('New password must be different');
  run('UPDATE users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1 WHERE id = ?', bcrypt.hashSync(next, 10), u.id);
  const fresh = get('SELECT * FROM users WHERE id = ?', u.id);
  audit(req, 'change_password', 'user', u.id);
  res.json({ token: signToken(fresh, req.tenant), user: publicUser(fresh) });
}));

r.put('/profile', authenticate, ah((req, res) => {
  const name = str(req.body.name, 'Name', { max: 100 });
  const email = str(req.body.email, 'Email', { required: false, max: 120 });
  run('UPDATE users SET name = ?, email = COALESCE(?, email) WHERE id = ?', name, email, req.user.id);
  res.json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', req.user.id)) });
}));

// ------------------------------------------------------------------ password reset
const RESET_MINUTES = 30;
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

// Always answers the same way, so the form can't be used to discover which e-mail addresses have accounts.
r.post('/forgot-password', publicTenant, ah((req, res) => {
  const email = str(req.body.email, 'Email', { max: 120 }).toLowerCase();
  const key = `forgot|${req.ip}|${req.tenant.code}`;
  if (!throttled(key)) {
    markFail(key); // every request counts, so a flood from one address is slowed down
    const u = get("SELECT * FROM users WHERE email = ? COLLATE NOCASE AND status = 'active'", email);
    if (u) {
      const token = crypto.randomBytes(32).toString('base64url');
      tx(() => {
        // a newer request invalidates older unused links
        run("UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL", u.id);
        run(`INSERT INTO password_resets(user_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+${RESET_MINUTES} minutes'))`, u.id, hashToken(token));
      });
      const link = `${config.appUrl}/reset-password?token=${token}&school=${encodeURIComponent(req.tenant.code)}`;
      const mail = passwordResetEmail({ name: u.name, link, minutes: RESET_MINUTES });
      queueEmail(u.email, mail.subject, mail.body);
      audit({ user: u, ip: req.ip }, 'password_reset_requested', 'user', u.id);
    }
  }
  res.json({ message: 'If an account uses that e-mail address, a reset link is on its way. The link is valid for 30 minutes.' });
}));

r.post('/reset-password', publicTenant, ah((req, res) => {
  const token = str(req.body.token, 'Reset link', { max: 200 });
  const next = str(req.body.new_password, 'New password', { min: 8, max: 100 });
  const row = get("SELECT user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')", hashToken(token));
  if (!row) throw bad('This reset link is invalid or has expired. Request a new one.');
  const u = get('SELECT * FROM users WHERE id = ?', row.user_id);
  if (!u || u.status !== 'active') throw bad('This account cannot be reset. Contact the school office.');
  tx(() => {
    run('UPDATE users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1 WHERE id = ?', bcrypt.hashSync(next, 10), u.id);
    run("UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL", u.id);
  });
  const mail = passwordChangedEmail({ name: u.name, byAdmin: false });
  queueEmail(u.email, mail.subject, mail.body);
  audit({ user: u, ip: req.ip }, 'password_reset', 'user', u.id);
  res.json({ message: 'Your password has been updated. You can sign in now.' });
}));

export default r;
