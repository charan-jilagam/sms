import { Router } from 'express';
import multer from 'multer';
import { get, all, run, tx, nextSeq, getSetting } from '../db/index.js';
import { ah, bad, notFound, conflict, str, int, mobile as vMobile } from '../utils/http.js';
import { publicTenant } from '../middleware/tenant.js';
import { branding } from '../utils/brand.js';
import { applicationFields, presentSession } from './admissions.js';
import { STATUS_LABEL, MESSAGES, addEvent, tellGuardian, prepareDocs, storeDocs, classNames, lastTen } from '../utils/applications.js';
import { featureOn } from '../utils/features.js';

/** Public admission portal: no sign-in. The school comes from the X-School header (or ?school=) like the login page. */
const r = Router();
r.use(publicTenant, (_req, _res, next) => (featureOn('admissions') ? next() : next(notFound('Online admissions are not available for this school.'))));

const hits = new Map();
function limit(max, windowMs) {
  return (req, _res, next) => {
    const k = `${req.baseUrl}${req.path}|${req.ip}`; const now = Date.now(); let t = hits.get(k);
    if (!t || t.reset < now) { t = { n: 0, reset: now + windowMs }; hits.set(k, t); }
    if (++t.n > max) return next(Object.assign(new Error('Too many attempts. Please try again later.'), { status: 429 }));
    return next();
  };
}
const mem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 4 } });
const docsUpload = (req, res, next) => mem.array('docs', 4)(req, res, (e) => (e ? next(bad(e.code === 'LIMIT_FILE_SIZE' ? 'Each document must be 2 MB or smaller' : 'Could not read the uploaded documents')) : next()));

const SESSIONS = `SELECT a.id, a.name, a.academic_year, a.starts_on, a.ends_on, a.seats, a.class_id, a.status, a.notes, c.name AS class_name,
  (SELECT COUNT(*) FROM students s WHERE s.admission_session_id = a.id) AS admitted,
  CASE WHEN a.status = 'closed' THEN 'closed' WHEN date('now') < a.starts_on THEN 'upcoming' WHEN date('now') > a.ends_on THEN 'ended' ELSE 'open' END AS phase
  FROM admission_sessions a LEFT JOIN classes c ON c.id = a.class_id`;

r.get('/options', ah((_req, res) => {
  const open = getSetting('admission_online', '1') !== '0';
  const sessions = all(`${SESSIONS} ORDER BY a.starts_on`).map(presentSession).filter((s) => s.accepting)
    .map((s) => ({ id: s.id, name: s.name, academic_year: s.academic_year, class_name: s.class_name || null, ends_on: s.ends_on, seats_left: s.seats_left }));
  const upcoming = all(`${SESSIONS} ORDER BY a.starts_on`).map(presentSession).filter((s) => s.phase === 'upcoming').map((s) => ({ name: s.name, starts_on: s.starts_on, class_name: s.class_name || null }));
  res.json({
    school: branding(), online_open: open, accepting: open && sessions.length > 0, sessions, upcoming, class_names: classNames(),
    branches: all("SELECT id, name FROM branches WHERE status = 'active' ORDER BY id"),
    instructions: getSetting('admission_instructions', ''), fee_note: getSetting('admission_fee_note', ''),
  });
}));

r.post('/apply', limit(10, 60 * 60 * 1000), docsUpload, ah((req, res) => {
  if (req.body.website) return res.status(201).json({ ok: true, ref_no: 'APP-0000' });      // hidden field: only bots fill it
  if (getSetting('admission_online', '1') === '0') throw bad('The school is not taking online applications right now.');
  const v = applicationFields(req.body);
  const sessionId = int(req.body.session_id, 'Admission session', { required: false, min: 1 });
  if (sessionId) {
    const row = get(`${SESSIONS} WHERE a.id = ?`, sessionId); if (!row) throw bad('That admission session does not exist');
    const s = presentSession(row); if (!s.accepting) throw bad(`"${s.name}" is not accepting applications (${s.is_full ? 'no seats left' : s.phase}).`);
    if (s.class_name && s.class_name !== v.applying_class) throw bad(`"${s.name}" is for class ${s.class_name} only.`);
  } else if (!all(`${SESSIONS}`).map(presentSession).some((s) => s.accepting)) throw bad('No admission session is open right now.');
  const dup = get("SELECT ref_no FROM admission_applications WHERE substr(replace(mobile,'+',''), -10) = ? AND lower(applicant_name) = lower(?) AND IFNULL(dob,'') = IFNULL(?, '') AND status NOT IN ('rejected','withdrawn')", lastTen(v.mobile), v.applicant_name, v.dob);
  if (dup) throw conflict(`An application for ${v.applicant_name} was already received (reference ${dup.ref_no}). Use "Track application" to see its status.`);
  const docs = prepareDocs(req.files, [].concat(req.body.doc_kinds || []));
  let branch = null;
  if (req.body.branch_id) { branch = int(req.body.branch_id, 'Branch', { min: 1 }); if (!get("SELECT 1 x FROM branches WHERE id = ? AND status = 'active'", branch)) throw bad('Branch does not exist'); }
  const id = tx(() => {
    const ref = nextSeq('application', `APP${new Date().getFullYear()}`, 4);
    const aid = run(`INSERT INTO admission_applications(ref_no, session_id, branch_id, applying_class, applicant_name, dob, gender, blood_group, guardian_name, relation, mobile, alt_mobile, email, address, previous_school, previous_class, message, source)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'online')`, ref, sessionId, branch, v.applying_class, v.applicant_name, v.dob, v.gender, v.blood_group, v.guardian_name, v.relation, v.mobile, v.alt_mobile, v.email, v.address, v.previous_school, v.previous_class, v.message).lastInsertRowid;
    addEvent(aid, 'new', 'Application received online'); storeDocs(aid, docs); return aid;
  });
  const a = get('SELECT * FROM admission_applications WHERE id = ?', id); const m = MESSAGES.received(a); tellGuardian(a, m[0], m[1]);
  res.status(201).json({ ok: true, ref_no: a.ref_no, message: 'Application received. Keep the reference number to track its progress.' });
}));

// Status by reference number + the mobile number given on the form.
r.post('/track', limit(30, 60 * 60 * 1000), ah((req, res) => {
  const ref = str(req.body.ref_no, 'Reference number', { max: 30 }).toUpperCase(); const mob = lastTen(vMobile(req.body.mobile, 'Mobile number'));
  const a = get('SELECT * FROM admission_applications WHERE ref_no = ?', ref);
  if (!a || lastTen(a.mobile) !== mob) throw notFound('No application found for that reference number and mobile number.');
  res.json({
    ref_no: a.ref_no, applicant_name: a.applicant_name, applying_class: a.applying_class, status: a.status, label: STATUS_LABEL[a.status], interview_at: a.status === 'interview' ? a.interview_at : null,
    submitted_on: a.created_at, school: branding().name,
    timeline: all('SELECT status, note, created_at FROM application_events WHERE application_id = ? AND public = 1 ORDER BY id', a.id).map((e) => ({ ...e, label: STATUS_LABEL[e.status] })),
  });
}));

export default r;
