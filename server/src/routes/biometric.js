import { Router } from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import { get, all, run, tx, getSetting, setSetting, delSetting } from '../db/index.js';
import { ah, bad, notFound, forbidden, conflict, str, num, int } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { publicTenant } from '../middleware/tenant.js';
import { audit } from '../utils/audit.js';
import { detectImage } from '../utils/photo.js';
import * as frs from '../utils/frs.js';
import { recordPunch, campus, outsideCampus } from '../utils/attendance.js';
import { employeeOfUser } from '../utils/hr.js';
import { computeDay } from '../utils/attendance.js';
import { localToday } from '../utils/tz.js';

/**
 * Face-recognition attendance for STAFF (teachers, drivers, office staff) - never students.
 *   JWT routes  : a staff member punches themselves from their phone/laptop camera; admin configures and enrols.
 *   Device routes (X-School + X-Device-Key): a wall-mounted kiosk or a push-capable device punches anyone it recognises.
 */
const r = Router();
const admin = requireRole('admin');
const mem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 5 } });
const oneImage = (field) => (req, res, next) => mem.single(field)(req, res, (e) => (e ? next(bad(e.code === 'LIMIT_FILE_SIZE' ? 'Image is too large (max 4 MB)' : 'Could not read the image upload')) : next()));
const manyImages = (field) => (req, res, next) => mem.array(field, 5)(req, res, (e) => (e ? next(bad(e.code === 'LIMIT_FILE_SIZE' ? 'Each image must be 4 MB or smaller' : 'Could not read the image upload')) : next()));
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const minSimilarity = () => { const v = Number(getSetting('frs_min_similarity')); return v > 0 && v <= 1 ? v : 0.5; };

// ----------------------------------------------------------------------------- device authentication
const tries = new Map();   // ip -> { n, reset }  (per-process; enough to stop key guessing)
function deviceAuth(req, _res, next) {
  const ip = req.ip || 'x'; const now = Date.now(); let t = tries.get(ip);
  if (!t || t.reset < now) { t = { n: 0, reset: now + 60000 }; tries.set(ip, t); }
  if (t.n >= 30) return next(Object.assign(new Error('Too many attempts. Wait a minute.'), { status: 429 }));
  const hash = getSetting('secret.device_key_hash'); const key = String(req.get('x-device-key') || '');
  const ok = hash && key && crypto.timingSafeEqual(Buffer.from(sha(key)), Buffer.from(hash));
  if (!ok) { t.n++; return next(Object.assign(new Error('Device key is not valid'), { status: 401 })); }
  req.device = true; next();
}
const deviceChain = [publicTenant, deviceAuth];

// ----------------------------------------------------------------------------- face matching
/** Image -> the single staff member in front of the camera, or a clear error. */
async function identify(file) {
  if (!file?.buffer?.length) throw bad('Take a photo first');
  const kind = detectImage(file.buffer); if (!kind) throw bad('The photo must be a JPEG, PNG or WEBP image');
  const out = await frs.recognize(file.buffer, kind.mime, minSimilarity());
  if (out.gallery_empty) throw bad('No faces are enrolled yet. Ask the admin to enrol staff first.');
  const faces = out.faces || [];
  if (!faces.length) throw bad('No face found. Look at the camera in good light and try again.');
  if (faces.length > 1) throw bad('More than one face in the picture. Only the staff member should be in front of the camera.');
  const f = faces[0];
  if (!f.is_known || !f.person_code || f.similarity < minSimilarity()) throw Object.assign(new Error('Face not recognised. Try again, or ask the office to enrol or fix your photos.'), { status: 404 });
  const code = frs.stripPrefix(f.person_code);
  const emp = code && get('SELECT * FROM employees WHERE lower(biometric_code) = lower(?) AND status = ?', code, 'active');
  if (!emp) throw Object.assign(new Error('Face not recognised for this school.'), { status: 404 });
  return { emp, similarity: f.similarity };
}
const coord = (v, name, lo, hi) => (v === undefined || v === '' || v === null ? null : num(v, name, { min: lo, max: hi }));
function punchResponse(out) {
  const d = out.day;
  return { ok: true, ignored: !!out.ignored, employee: out.employee, kind: out.punch?.kind, at: out.punch?.punched_at,
    first_in: d?.first_in || null, worked_minutes: d?.worked_minutes ?? null, late_minutes: d?.late_minutes ?? 0, late: !!out.late_alert, outside_campus: !!out.punch?.outside_campus,
    message: out.ignored ? 'Already recorded a moment ago' : out.punch.kind === 'in' ? (out.late_alert ? `Checked in - ${out.late_alert.minutes} min late` : 'Checked in') : 'Checked out' };
}

// ----------------------------------------------------------------------------- live camera guidance (auto-capture)
// The camera page sends a small frame about twice a second; the face service's own detector says where the face is,
// and the page captures by itself once one face is the right size, centred and steady. Identifies nobody, stores nothing.
const guideHits = new Map();
function guideLimit(req, _res, next) {
  const ip = req.ip || 'x'; const now = Date.now(); let t = guideHits.get(ip);
  if (!t || t.reset < now) { t = { n: 0, reset: now + 60000 }; guideHits.set(ip, t); }
  if (++t.n > 400) return next(Object.assign(new Error('Too many camera checks. Wait a moment.'), { status: 429 }));
  next();
}
export function judgeFace(faces, w, h) {
  if (!faces.length) return { faces: 0, ready: false, hint: 'No face found. Look at the camera' };
  if (faces.length > 1) return { faces: faces.length, ready: false, hint: 'Only one person in the picture, please' };
  const f = faces[0]; const [x1, y1, x2, y2] = f.bbox; const ratio = (x2 - x1) / w;
  const dx = Math.abs((x1 + x2) / 2 / w - 0.5), dy = Math.abs((y1 + y2) / 2 / h - 0.5);
  let hint = null;
  if (ratio < 0.18) hint = 'Move a little closer';
  else if (ratio > 0.75) hint = 'Move a little further back';
  else if (dx > 0.2 || dy > 0.22) hint = 'Centre your face in the frame';
  else if ((f.det_score ?? 1) < 0.6) hint = 'Hold still and face the camera in good light';
  return { faces: 1, ready: hint === null, hint, box: [x1 / w, y1 / h, x2 / w, y2 / h] };
}
async function guide(req) {
  const file = req.file; if (!file?.buffer?.length) throw bad('No frame received');
  const kind = detectImage(file.buffer); if (!kind) throw bad('The frame must be a JPEG, PNG or WEBP image');
  const w = Number(req.body.w), h = Number(req.body.h);
  if (!(w >= 64 && w <= 8000 && h >= 64 && h <= 8000)) throw bad('Frame width and height are required');
  const out = await frs.recognize(file.buffer, kind.mime, minSimilarity());
  return judgeFace(out.faces || [], w, h);
}
r.post('/guide', authenticate, guideLimit, oneImage('image'), ah(async (req, res) => {
  if (req.user.role === 'parent' || req.user.role === 'student') throw forbidden('Face check is for staff only');
  res.json(await guide(req));
}));
r.post('/device/guide', ...deviceChain, guideLimit, oneImage('image'), ah(async (req, res) => res.json(await guide(req))));

// A staff member punches themselves (must be their own face).
r.post('/punch-face', authenticate, oneImage('image'), ah(async (req, res) => {
  const me = employeeOfUser(req.user.id);
  if (!me || req.user.role === 'parent' || req.user.role === 'student') throw forbidden('Face punch is for staff only');
  const { emp, similarity } = await identify(req.file);
  if (emp.id !== me.id) throw forbidden('This face does not match your account. Attendance was not recorded.');
  const lat = coord(req.body.lat, 'lat', -90, 90), lng = coord(req.body.lng, 'lng', -180, 180);
  if (getSetting('punch_require_campus') === '1' && campus()) {
    if (lat === null || lng === null) throw bad('Location is needed to punch. Allow location access in your browser.');
    if (outsideCampus(lat, lng)) throw forbidden('You are outside the school campus. Punch from the school.');
  }
  const out = recordPunch({ employeeId: me.id, source: 'face', confidence: similarity, lat, lng });
  res.status(out.ignored ? 200 : 201).json(punchResponse(out));
}));

// Wall-mounted kiosk: recognises whoever stands in front of the camera.
r.post('/device/punch-face', ...deviceChain, oneImage('image'), ah(async (req, res) => {
  const { emp, similarity } = await identify(req.file);
  const out = recordPunch({ employeeId: emp.id, source: 'face', confidence: similarity });
  res.status(out.ignored ? 200 : 201).json(punchResponse(out));
}));
// Push device (fingerprint / card / any machine that can call a URL): { emp_code, timestamp?, direction? }
r.post('/device/punch', ...deviceChain, ah((req, res) => {
  const code = str(req.body.emp_code, 'emp_code', { max: 40 });
  const emp = get("SELECT * FROM employees WHERE (lower(biometric_code) = lower(?) OR lower(emp_code) = lower(?)) AND status = 'active'", code, code);
  if (!emp) throw notFound('Unknown staff code');
  const dir = req.body.direction === undefined || req.body.direction === '' ? null : String(req.body.direction).toLowerCase();
  if (dir !== null && !['in', 'out'].includes(dir)) throw bad('direction must be in or out');
  const out = recordPunch({ employeeId: emp.id, at: req.body.timestamp, direction: dir, source: 'device' });
  res.status(out.ignored ? 200 : 201).json(punchResponse(out));
}));
r.get('/device/ping', ...deviceChain, (_req, res) => res.json({ ok: true, school: getSetting('school_name') }));

// ----------------------------------------------------------------------------- admin: setup
const view = () => ({
  frs_url: frs.frsConfig()?.url || '', has_api_key: !!frs.frsConfig()?.key, from_env: !!frs.frsConfig()?.fromEnv, min_similarity: minSimilarity(),
  device_key_set: !!getSetting('secret.device_key_hash'), campus: campus() || { lat: null, lng: null, radius_m: 300 }, require_campus: getSetting('punch_require_campus') === '1',
  enrolled: get("SELECT COUNT(*) n FROM employees WHERE status='active' AND face_enrolled_at IS NOT NULL").n, active_staff: get("SELECT COUNT(*) n FROM employees WHERE status='active'").n,
  person_prefix: frs.personPrefix(),
});
r.get('/config', authenticate, admin, ah((_req, res) => res.json(view())));
r.put('/config', authenticate, admin, ah((req, res) => {
  const b = req.body;
  const envManaged = !!frs.frsConfig()?.fromEnv;   // FRS_URL / FRS_API_KEY in .env cannot be overridden from the screen
  if (!envManaged && b.frs_url !== undefined) { if (String(b.frs_url).trim() === '') { delSetting('frs_url'); } else setSetting('frs_url', frs.validateFrsUrl(String(b.frs_url).trim())); }
  if (!envManaged && b.api_key !== undefined && b.api_key !== '') setSetting('secret.frs_api_key', str(b.api_key, 'API key', { max: 200 }));
  if (!envManaged && b.clear_api_key) delSetting('secret.frs_api_key');
  if (b.min_similarity !== undefined) setSetting('frs_min_similarity', String(num(b.min_similarity, 'Minimum similarity', { min: 0.2, max: 0.99 })));
  const lat = b.campus_lat, lng = b.campus_lng;
  if (lat !== undefined || lng !== undefined) {
    if ((lat === '' || lat === null) && (lng === '' || lng === null)) { delSetting('campus_lat'); delSetting('campus_lng'); }
    else { setSetting('campus_lat', String(num(lat, 'Campus latitude', { min: -90, max: 90 }))); setSetting('campus_lng', String(num(lng, 'Campus longitude', { min: -180, max: 180 }))); }
  }
  if (b.campus_radius_m !== undefined) setSetting('campus_radius_m', String(int(b.campus_radius_m, 'Campus radius', { min: 30, max: 5000 })));
  if (b.require_campus !== undefined) setSetting('punch_require_campus', b.require_campus ? '1' : '0');
  audit(req, 'update_biometric_config', 'settings', null, { frs_url: !!b.frs_url, api_key: !!b.api_key });
  res.json(view());
}));
r.post('/device-key/rotate', authenticate, admin, ah((req, res) => {
  const key = `vd_${crypto.randomBytes(24).toString('base64url')}`;
  setSetting('secret.device_key_hash', sha(key));
  audit(req, 'rotate_device_key', 'settings', null);
  res.json({ device_key: key, note: 'Copy it now: it is shown only once. Any device using the old key stops working.' });
}));
r.get('/status', authenticate, admin, ah(async (_req, res) => {
  if (!frs.frsConfig()) return res.json({ configured: false, reachable: false });
  try { const h = await frs.health(); await frs.checkKey(); res.json({ configured: true, reachable: true, key_ok: true, from_env: !!frs.frsConfig().fromEnv, detail: h }); }
  catch (e) { res.json({ configured: true, reachable: false, error: e.message }); }
}));

// A face that is already enrolled for somebody else is refused: one face, one staff record.
const dupSimilarity = () => { const v = Number(getSetting('frs_duplicate_similarity')); return v > 0 && v <= 1 ? v : Math.max(minSimilarity(), 0.55); };
/** Throws when any photo shows a face already enrolled under a different code. Also insists on exactly one face per photo. */
async function assertNewFace(prepared, ownCode) {
  for (let i = 0; i < prepared.length; i++) {
    const out = await frs.recognize(prepared[i].buf, prepared[i].mime, dupSimilarity());
    const faces = out.faces || [];
    if (!faces.length) throw bad(`Photo ${i + 1}: no face found. Use a clear, front-facing picture in good light.`);
    if (faces.length > 1) throw bad(`Photo ${i + 1} shows more than one face. Only the staff member should be in the picture.`);
    const f = faces[0];
    if (f.is_known && f.person_code && String(f.person_code).toLowerCase() !== ownCode.toLowerCase() && f.similarity >= dupSimilarity()) {
      const mine = frs.stripPrefix(f.person_code);
      const other = mine && get('SELECT name, emp_code FROM employees WHERE lower(biometric_code) = lower(?)', mine);
      throw conflict(other ? `Photo ${i + 1}: this face is already enrolled for ${other.name} (${other.emp_code}). A face can belong to one staff member only. Delete that enrolment first if it is wrong.`
        : `Photo ${i + 1}: this face is already enrolled for another record. A face can belong to one staff member only.`);
    }
  }
}

// Enrol a staff member: 1-5 clear face photos, front first. Re-enrolling replaces the earlier photos.
r.post('/enroll/:employeeId', authenticate, admin, manyImages('photos'), ah(async (req, res) => {
  const emp = get('SELECT * FROM employees WHERE id = ?', req.params.employeeId); if (!emp) throw notFound('Staff member not found');
  if (!emp.biometric_code) throw bad('This staff member has no biometric code. Set one on the staff record first.');
  const files = req.files || []; if (!files.length) throw bad('Choose at least one clear photo of the face');
  const names = ['front', 'left_45', 'right_45'];
  const prepared = files.map((f, i) => { const k = detectImage(f.buffer); if (!k) throw bad(`Photo ${i + 1} must be a JPEG, PNG or WEBP image`); return { buf: f.buffer, mime: k.mime, name: `${names[i] || 'front'}.${k.ext}` }; });
  const code = frs.personCodeOf(emp.biometric_code);
  await assertNewFace(prepared, code);
  const replaced = await frs.removePerson(code);               // re-enrolment replaces; a first enrolment finds nothing to remove
  let out;
  try { out = await frs.enroll(code, emp.name, prepared); }
  catch (e) { if (replaced) run('UPDATE employees SET face_enrolled_at = NULL WHERE id = ?', emp.id); throw e; }   // the old photos are gone, so do not claim they still exist
  if (out.success_count > 0) run("UPDATE employees SET face_enrolled_at = datetime('now') WHERE id = ?", emp.id);
  else { try { await frs.removePerson(code); } catch { /* nothing to clean up */ } run('UPDATE employees SET face_enrolled_at = NULL WHERE id = ?', emp.id); }
  audit(req, 'enroll_face', 'employee', emp.id, { photos: files.length, ok: out.success_count, replaced });
  res.status(out.success_count ? 201 : 400).json({ ok: out.success_count > 0, enrolled: out.success_count, replaced, results: out.results || [], error: out.success_count ? undefined : 'No usable face was found in the photos. Use a clear, front-facing picture.' });
}));

// Remove a staff member's face data: the administrator for anyone, a staff member for themselves.
async function dropFace(emp) {
  if (emp.biometric_code) await frs.removePerson(frs.personCodeOf(emp.biometric_code));   // throws when the face service cannot be reached: nothing is marked deleted then
  run('UPDATE employees SET face_enrolled_at = NULL WHERE id = ?', emp.id);
}
r.delete('/enroll/:employeeId', authenticate, admin, ah(async (req, res) => {
  const emp = get('SELECT * FROM employees WHERE id = ?', req.params.employeeId); if (!emp) throw notFound('Staff member not found');
  await dropFace(emp); audit(req, 'delete_face', 'employee', emp.id);
  res.json({ ok: true });
}));
r.delete('/my-face', authenticate, ah(async (req, res) => {
  const me = employeeOfUser(req.user.id);
  if (!me || req.user.role === 'parent' || req.user.role === 'student') throw forbidden('Face data belongs to staff only');
  await dropFace(me); audit(req, 'delete_own_face', 'employee', me.id);
  res.json({ ok: true });
}));
r.get('/enrollment', authenticate, admin, ah((_req, res) => res.json({ rows: all("SELECT id AS employee_id, emp_code, biometric_code, name, type, face_enrolled_at FROM employees WHERE status = 'active' ORDER BY type, name") })));

export default r;
