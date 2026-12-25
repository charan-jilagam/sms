import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { all, getSetting, setSetting, delSetting, currentTenant } from '../db/index.js';
import { uploadRoot } from './paths.js';
import { detectImage } from './photo.js';
import { bad } from './http.js';

/**
 * School branding. The logo is one image per school (PNG / JPEG / WEBP, max 2 MB) stored in uploads/branding and
 * shown on the login page, reports, ID cards, fee receipts, HR letters and question papers.
 */
const abs = (rel) => {
  if (!rel) return null;
  const root = path.resolve(uploadRoot()); const a = path.resolve(root, rel);
  return a.startsWith(root + path.sep) ? a : null;
};

export function saveLogo(buf) {
  const kind = detectImage(buf);
  if (!kind) throw bad('Logo must be a PNG, JPEG or WEBP image');
  const old = getSetting('school_logo');
  const rel = `branding/logo-${crypto.randomBytes(6).toString('hex')}.${kind.ext}`;
  const a = abs(rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, buf);
  setSetting('school_logo', rel); setSetting('school_logo_v', Date.now().toString(36));
  const o = abs(old); if (o) fs.rmSync(o, { force: true });
}
export function removeLogo() {
  const o = abs(getSetting('school_logo')); if (o) fs.rmSync(o, { force: true });
  delSetting('school_logo'); setSetting('school_logo_v', Date.now().toString(36));
}
/** Absolute path + mime of the current school's logo, or null. */
export function logoFile() {
  const a = abs(getSetting('school_logo')); if (!a || !fs.existsSync(a)) return null;
  const kind = detectImage(fs.readFileSync(a)); return kind ? { path: a, mime: kind.mime } : null;
}
export const logoUrl = () => (logoFile() ? `/api/public/logo/${currentTenant().code}?v=${getSetting('school_logo_v', '1')}` : null);

const PUBLIC_KEYS = ['school_name', 'school_tagline', 'school_address', 'school_phone', 'school_email', 'principal_name', 'registration_no', 'website', 'brand_color', 'currency', 'academic_year'];
/** Name / address / logo block printed on every document. */
export function branding(branch = null) {
  const s = Object.fromEntries(all(`SELECT key, value FROM settings WHERE key IN (${PUBLIC_KEYS.map(() => '?').join(',')})`, ...PUBLIC_KEYS).map((x) => [x.key, x.value]));
  return {
    code: currentTenant().code, name: s.school_name || 'School', tagline: s.school_tagline || '', logo_url: logoUrl(), color: s.brand_color || '#4f46e5',
    address: branch?.address || s.school_address || '', phone: branch?.phone || s.school_phone || '', email: branch?.email || s.school_email || '',
    principal: branch?.principal_name || s.principal_name || '', registration_no: s.registration_no || '', website: s.website || '',
    branch: branch ? { id: branch.id, name: branch.name, code: branch.code, is_main: !!branch.is_main } : null,
  };
}

const memUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
/** multer wrapper for a single image field, reporting problems as normal 400 responses. */
export const imageField = (field, label = 'Image') => (req, res, next) => memUpload.single(field)(req, res, (err) => {
  if (!err) return next();
  return next(bad(err.code === 'LIMIT_FILE_SIZE' ? `${label} must be 2 MB or smaller` : `Could not read the ${label.toLowerCase()} upload`));
});
