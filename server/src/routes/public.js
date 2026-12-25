import { Router } from 'express';
import fs from 'node:fs';
import { ah, notFound } from '../utils/http.js';
import { config } from '../config.js';
import { getSetting } from '../db/index.js';
import { listSchoolRows, tenantFor } from '../db/tenants.js';
import { withSchool } from '../db/tenants.js';
import { publicTenant } from '../middleware/tenant.js';
import { branding, logoFile } from '../utils/brand.js';
import apply from './apply.js';

/** Nothing here needs a login: it is what the sign-in page shows (school picker, logo, name). */
const r = Router();

r.get('/schools', ah((_req, res) => {
  if (!config.publicSchoolList) return res.json({ rows: [] });
  const rows = listSchoolRows().filter((s) => s.status === 'active').map((s) => withSchool(s.code, () => ({ code: s.code, name: getSetting('school_name', s.name), logo_url: branding().logo_url })));
  res.json({ rows });
}));

r.use('/admissions', apply);          // online admission form + application tracking

r.get('/branding', publicTenant, ah((req, res) => res.json(branding())));

r.get('/logo/:code', ah((req, res) => {
  const t = tenantFor(req.params.code); if (!t) throw notFound();
  const f = withSchool(t.code, () => logoFile()); if (!f) throw notFound('No logo');
  res.setHeader('Content-Type', f.mime); res.setHeader('Cache-Control', 'public, max-age=86400');
  fs.createReadStream(f.path).pipe(res);
}));

export default r;
