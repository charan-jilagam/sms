import { runInTenant } from '../db/index.js';
import { tenantFor, onlyActiveSchoolCode } from '../db/tenants.js';
import { bad, notFound } from '../utils/http.js';

/** Which school a not-yet-signed-in request is for: X-School header, `school` field, or the only school there is. */
export function schoolCodeOf(req) {
  return String(req.get('x-school') || req.body?.school || req.query?.school || '').trim().toLowerCase();
}

/** For public routes (login, register, password reset, branding): puts the request inside the right school's database. */
export function publicTenant(req, _res, next) {
  const code = schoolCodeOf(req) || onlyActiveSchoolCode();
  if (!code) return next(bad('Please choose your school'));
  const t = tenantFor(code);
  if (!t) return next(notFound('School not found or not active'));
  req.tenant = t;
  return runInTenant(t, next);
}
