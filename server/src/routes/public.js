import { Router } from 'express';
import fs from 'node:fs';
import { ah, notFound } from '../utils/http.js';
import { config } from '../config.js';
import { getSetting } from '../db/index.js';
import { listSchoolRows, tenantFor, onSchoolsChanged } from '../db/tenants.js';
import { withSchool } from '../db/tenants.js';
import { publicTenant } from '../middleware/tenant.js';
import { branding, logoFile } from '../utils/brand.js';
import apply from './apply.js';
import contact from './contact.js';
import { memo } from '../utils/cache.js';

/** Nothing here needs a login: it is what the sign-in page shows (school picker, logo, name). */
const r = Router();

// The school picker is requested by every visitor of the landing / sign-in page, and opens every school's database, so it is computed at most every 15 seconds.
const schoolList = memo(15, () => listSchoolRows().filter((s) => s.status === 'active').map((s) => withSchool(s.code, () => ({ code: s.code, name: getSetting('school_name', s.name), logo_url: branding().logo_url }))));
onSchoolsChanged(() => schoolList.clear());
r.get('/schools', ah((_req, res) => {
  if (!config.publicSchoolList) return res.json({ rows: [] });
  res.set('Cache-Control', 'public, max-age=15').json({ rows: schoolList() });
}));

r.use('/contact', contact);          // website contact / demo-request form

r.use('/admissions', apply);          // online admission form + application tracking

r.get('/branding', publicTenant, ah((req, res) => res.json(branding())));

r.get('/logo/:code', ah((req, res) => {
  const t = tenantFor(req.params.code); if (!t) throw notFound();
  const f = withSchool(t.code, () => logoFile()); if (!f) throw notFound('No logo');
  res.setHeader('Content-Type', f.mime); res.setHeader('Cache-Control', 'public, max-age=86400');
  fs.createReadStream(f.path).pipe(res);
}));

export default r;
