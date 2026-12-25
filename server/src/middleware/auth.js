import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { get, currentTenant, runInTenant } from '../db/index.js';
import { platform, tenantFor } from '../db/tenants.js';
import { unauthorized, forbidden, bad, HttpError } from '../utils/http.js';
import { assertApiAllowed } from '../utils/features.js';

export function signToken(user, tenant = currentTenant(), extra = {}, expiresIn = config.jwtExpiresIn) {
  return jwt.sign({ sub: user.id, v: user.token_version, sch: tenant.code, ...extra }, config.jwtSecret, { expiresIn });
}
export function signPlatformToken(pu) {
  return jwt.sign({ sub: pu.id, v: pu.token_version, pl: 1 }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

const bearer = (req) => { const h = req.headers.authorization || ''; return h.startsWith('Bearer ') ? h.slice(7) : req.query.token; };
function decode(req) {
  const token = bearer(req);
  if (!token) throw unauthorized();
  try { return jwt.verify(token, config.jwtSecret); } catch { throw unauthorized('Session expired, please sign in again'); }
}
function platformUser(payload) {
  const pu = platform().prepare('SELECT * FROM platform_admins WHERE id = ?').get(payload.sub);
  if (!pu || pu.token_version !== payload.v || pu.status !== 'active') throw unauthorized('Session expired, please sign in again');
  return { id: pu.id, name: pu.name, email: pu.email, role: 'superadmin', platform: true };
}

/**
 * Verifies the JWT, puts the request inside the right school's database, AND re-reads the user row on every request.
 * A deactivated / rejected account, or a bumped token_version (password reset, forced logout), is therefore locked out immediately.
 * Group owner (platform) tokens are not valid for school routes: they "enter" a school to get a school token.
 */
export function authenticate(req, _res, next) {
  if (req.user && req.tenant) return runInTenant(req.tenant, next);   // already done by an earlier router
  let payload;
  try { payload = decode(req); } catch (e) { return next(e); }
  if (payload.pl) return next(forbidden('Open a school from the group console first'));
  const tenant = tenantFor(payload.sch || config.defaultSchoolCode);
  if (!tenant) return next(unauthorized('This school is not available. Please contact the group administrator.'));
  return runInTenant(tenant, () => {
    try {
      const u = get('SELECT id, name, email, mobile, role, status, must_change_password, token_version, branch_id FROM users WHERE id = ?', payload.sub);
      if (!u || u.token_version !== payload.v) return next(unauthorized('Session expired, please sign in again'));
      if (u.status !== 'active') return next(forbidden(`Your account is ${u.status}. Please contact the school office.`));
      assertApiAllowed(tenant.code, req.originalUrl.split('?')[0].replace(/^\/api/, '').toLowerCase());   // a feature switched off for this school answers 403
      req.user = u; req.tenant = tenant; req.school = tenant.code;
      if (payload.imp) req.impersonatedBy = payload.imp;
      // Branch scope: a user tied to one branch always sees only that branch; admins / finance may pick one with X-Branch-Id (or "all").
      req.branchId = null;
      if (u.branch_id) req.branchId = u.branch_id;
      else if (['admin', 'finance'].includes(u.role)) {
        const h = req.get('x-branch-id');
        if (h && h !== 'all') {
          if (!/^\d+$/.test(h) || !get("SELECT 1 x FROM branches WHERE id = ? AND status = 'active'", Number(h))) return next(bad('Unknown or inactive branch. Choose a branch again.'));
          req.branchId = Number(h);
        }
      }
    } catch (e) { return next(e); }
    return next();
  });
}

/** Group-owner routes (create schools, enter a school). */
export function authenticatePlatform(req, _res, next) {
  try { const payload = decode(req); if (!payload.pl) throw forbidden('Group owner access only'); req.user = platformUser(payload); next(); } catch (e) { next(e); }
}

/** For /auth/me: accepts both a school token and a group-owner token. */
export function authenticateAny(req, res, next) {
  try { const payload = decode(req); if (payload.pl) { req.user = platformUser(payload); return next(); } } catch (e) { return next(e); }
  return authenticate(req, res, next);
}

export const requireRole = (...roles) => (req, _res, next) =>
  roles.includes(req.user?.role) ? next() : next(forbidden());

export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra ? { details: err.extra } : {}) });
  if (err?.status && err?.message && !err.code) return res.status(err.status).json({ error: err.message });
  if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE' || err?.code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
    return res.status(409).json({ error: friendlyConstraint(err.message) });
  }
  if (err?.code?.startsWith?.('SQLITE_CONSTRAINT')) {
    return res.status(400).json({ error: err.code === 'SQLITE_CONSTRAINT_TRIGGER' ? err.message : friendlyConstraint(err.message) });
  }
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File is too large (max 10 MB)' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  console.error(err);
  res.status(500).json({ error: config.isProd ? 'Internal server error' : err.message });
}

function friendlyConstraint(msg = '') {
  if (msg.includes('students.mobile, students.name')) return 'A student with this name and mobile number already exists';
  if (msg.includes('students.admission_no')) return 'Admission number already exists';
  if (msg.includes('users.email')) return 'This email is already registered';
  if (msg.includes('users.mobile')) return 'This mobile number is already registered';
  if (msg.includes('FOREIGN KEY')) return 'This record is linked to other data and cannot be changed this way';
  if (msg.includes('CHECK')) return 'One of the values is not allowed';
  const m = msg.match(/UNIQUE constraint failed: ([\w.]+)/);
  return m ? `Duplicate value for ${m[1].split('.').pop().replace(/_/g, ' ')}` : 'Duplicate or invalid value';
}
