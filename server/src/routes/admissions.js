import { Router } from 'express';
import fs from 'node:fs';
import multer from 'multer';
import { get, all, run, tx, nextSeq, getSetting, setSetting } from '../db/index.js';
import { ah, bad, notFound, conflict, str, int, date, oneOf, flag, mobile as vMobile } from '../utils/http.js';
import { branchSql, pickBranch } from '../utils/branch.js';
import { STATUSES, NEXT, STATUS_LABEL, MESSAGES, addEvent, tellGuardian, prepareDocs, storeDocs, docFile, removeDocFiles, classNames, DOC_KINDS } from '../utils/applications.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';

/**
 * Admission sessions: a named intake window ("2027 Nursery intake", "Class 6 — Round 2").
 * The stored `status` is only a manual switch (open/closed). Whether a session is upcoming,
 * running or ended is derived from its dates on every read, so nothing goes stale.
 */
const r = Router();
r.use(authenticate, requireRole('admin'));

const SESSION_SQL = `SELECT a.id, a.name, a.academic_year, a.starts_on, a.ends_on, a.seats, a.class_id, a.status, a.notes,
  c.name || '-' || c.section AS class_label,
  (SELECT COUNT(*) FROM students s WHERE s.admission_session_id = a.id) AS admitted,
  CASE WHEN a.status = 'closed' THEN 'closed'
       WHEN date('now') < a.starts_on THEN 'upcoming'
       WHEN date('now') > a.ends_on THEN 'ended'
       ELSE 'open' END AS phase
  FROM admission_sessions a LEFT JOIN classes c ON c.id = a.class_id`;

/** Adds the derived fields the UI and the admission check need. */
export function presentSession(row) {
  const seats_left = row.seats == null ? null : Math.max(0, row.seats - row.admitted);
  return {
    ...row,
    seats_left,
    is_full: seats_left === 0,
    accepting: row.phase === 'open' && (seats_left === null || seats_left > 0),
  };
}

const loadSession = (id) => get(`${SESSION_SQL} WHERE a.id = ?`, id);

/** Used when enrolling a student through a session. Throws a 400 with the reason when the session can't take them. */
export function assertAdmissionOpen(sessionId) {
  const row = loadSession(sessionId);
  if (!row) throw bad('Admission session does not exist');
  const p = presentSession(row);
  if (p.phase !== 'open') throw bad(`Admission session "${row.name}" is ${p.phase}.`);
  if (p.is_full) throw bad(`Admission session "${row.name}" is full.`);
  return row;
}

function validate(b, existingId = null) {
  const starts_on = date(b.starts_on, 'Start date');
  const ends_on = date(b.ends_on, 'End date');
  if (ends_on < starts_on) throw bad('End date must be on or after the start date');
  const v = {
    name: str(b.name, 'Session name', { max: 100 }),
    academic_year: str(b.academic_year, 'Academic year', { required: false, max: 20 }),
    starts_on,
    ends_on,
    seats: int(b.seats, 'Seats', { required: false, min: 0, max: 100000 }),
    class_id: int(b.class_id, 'Class', { required: false, min: 1 }),
    notes: str(b.notes, 'Notes', { required: false, max: 500 }),
  };
  if (v.class_id && !get('SELECT id FROM classes WHERE id = ?', v.class_id)) throw bad('Class does not exist');
  const clash = get(
    "SELECT id FROM admission_sessions WHERE name = ? COLLATE NOCASE AND IFNULL(academic_year, '') = ? AND id IS NOT ?",
    v.name, v.academic_year || '', existingId,
  );
  if (clash) throw bad(`A session called "${v.name}" already exists for that academic year`);
  return v;
}

r.get('/sessions', ah((_req, res) => {
  res.json({ rows: all(`${SESSION_SQL} ORDER BY a.starts_on DESC, a.id DESC`).map(presentSession) });
}));

r.post('/sessions', ah((req, res) => {
  const v = validate(req.body);
  const id = run(
    "INSERT INTO admission_sessions(name, academic_year, starts_on, ends_on, seats, class_id, status, notes) VALUES (?,?,?,?,?,?, 'open', ?)",
    v.name, v.academic_year, v.starts_on, v.ends_on, v.seats, v.class_id, v.notes,
  ).lastInsertRowid;
  audit(req, 'create_admission_session', 'admission_session', id);
  res.status(201).json(presentSession(loadSession(id)));
}));

r.put('/sessions/:id', ah((req, res) => {
  const existing = loadSession(req.params.id);
  if (!existing) throw notFound('Admission session not found');
  const v = validate(req.body, existing.id);
  const status = oneOf(req.body.status ?? existing.status, ['open', 'closed'], 'Status');
  if (v.seats != null && v.seats < existing.admitted) {
    throw bad(`Seats cannot be lower than the ${existing.admitted} students already admitted`);
  }
  run(
    'UPDATE admission_sessions SET name=?, academic_year=?, starts_on=?, ends_on=?, seats=?, class_id=?, status=?, notes=?, updated_at=datetime(\'now\') WHERE id=?',
    v.name, v.academic_year, v.starts_on, v.ends_on, v.seats, v.class_id, status, v.notes, existing.id,
  );
  audit(req, 'update_admission_session', 'admission_session', existing.id);
  res.json(presentSession(loadSession(existing.id)));
}));

r.delete('/sessions/:id', ah((req, res) => {
  const existing = loadSession(req.params.id);
  if (!existing) throw notFound('Admission session not found');
  if (existing.admitted > 0) throw bad(`${existing.admitted} student(s) were admitted through this session. Close it instead of deleting it.`);
  run('DELETE FROM admission_sessions WHERE id = ?', existing.id);
  audit(req, 'delete_admission_session', 'admission_session', existing.id);
  res.json({ ok: true });
}));

r.get('/sessions/:id/students', ah((req, res) => {
  if (!loadSession(req.params.id)) throw notFound('Admission session not found');
  res.json({
    rows: all(`SELECT s.id, s.name, s.admission_no, s.admitted_on, c.name || '-' || c.section AS class_label
      FROM students s LEFT JOIN classes c ON c.id = s.class_id
      WHERE s.admission_session_id = ? ORDER BY s.admitted_on DESC, s.id DESC`, req.params.id),
  });
}));

// =====================================================================================================================
// Applications: the admission pipeline (online form, walk-in entry, shortlist, interview, offer, admit).
// =====================================================================================================================
const mem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 4 } });
const docsUpload = (req, res, next) => mem.array('docs', 4)(req, res, (e) => (e ? next(bad(e.code === 'LIMIT_FILE_SIZE' ? 'Each document must be 2 MB or smaller' : 'Could not read the uploaded documents')) : next()));
const EMAIL = /^\S+@\S+\.\S+$/;
const AGE = (d) => (Date.now() - Date.parse(d)) / (365.25 * 864e5);

/** Validates the child / guardian details of an application (shared by the public form and the office). */
export function applicationFields(b, { requireClass = true } = {}) {
  const v = {
    applicant_name: str(b.applicant_name, "Child's name", { max: 100 }),
    dob: date(b.dob, 'Date of birth', { required: false }),
    gender: oneOf(b.gender || null, ['male', 'female', 'other'], 'Gender', { required: false }),
    blood_group: str(b.blood_group, 'Blood group', { required: false, max: 5 }),
    guardian_name: str(b.guardian_name, "Parent / guardian's name", { max: 100 }),
    relation: str(b.relation, 'Relation', { required: false, max: 30 }),
    mobile: vMobile(b.mobile, 'Mobile number'),
    alt_mobile: vMobile(b.alt_mobile, 'Alternate mobile', { required: false }),
    email: str(b.email, 'E-mail', { required: false, max: 120 }),
    address: str(b.address, 'Address', { required: false, max: 300 }),
    previous_school: str(b.previous_school, 'Previous school', { required: false, max: 120 }),
    previous_class: str(b.previous_class, 'Previous class', { required: false, max: 40 }),
    message: str(b.message, 'Message', { required: false, max: 600 }),
    applying_class: str(b.applying_class, 'Class applying for', { required: requireClass, max: 40 }),
  };
  if (v.email && !EMAIL.test(v.email)) throw bad('E-mail is not valid');
  if (v.dob) { if (v.dob > new Date().toISOString().slice(0, 10)) throw bad('Date of birth cannot be in the future'); if (AGE(v.dob) > 25) throw bad('Date of birth looks wrong'); }
  const names = classNames();
  if (v.applying_class && names.length && !names.includes(v.applying_class)) throw bad(`"${v.applying_class}" is not a class of this school`);
  return v;
}
const COLS = ['applicant_name', 'dob', 'gender', 'blood_group', 'guardian_name', 'relation', 'mobile', 'alt_mobile', 'email', 'address', 'previous_school', 'previous_class', 'message', 'applying_class'];

const APP_SQL = `SELECT a.*, s.name AS session_name, COALESCE(a.branch_id, 1) AS branch, (SELECT COUNT(*) FROM application_docs d WHERE d.application_id = a.id) AS docs
  FROM admission_applications a LEFT JOIN admission_sessions s ON s.id = a.session_id`;
const loadApp = (id) => { const a = get(`${APP_SQL} WHERE a.id = ?`, id); if (!a) throw notFound('Application not found'); return a; };
const withHistory = (a) => ({ ...a, label: STATUS_LABEL[a.status], next: NEXT[a.status], events: all('SELECT * FROM application_events WHERE application_id = ? ORDER BY id', a.id), documents: all('SELECT id, kind, original_name, mime, size, created_at FROM application_docs WHERE application_id = ? ORDER BY id', a.id) });

r.get('/applications', ah((req, res) => {
  const bs = branchSql(req, 'a.branch_id'); const where = [bs.sql]; const p = [...bs.params];
  if (req.query.status && STATUSES.includes(req.query.status)) { where.push('a.status = ?'); p.push(req.query.status); }
  if (req.query.session_id) { where.push('a.session_id = ?'); p.push(Number(req.query.session_id)); }
  if (req.query.applying_class) { where.push('a.applying_class = ?'); p.push(String(req.query.applying_class)); }
  if (req.query.q) { const q = `%${String(req.query.q).trim().replace(/[%_]/g, '')}%`; where.push('(a.applicant_name LIKE ? OR a.guardian_name LIKE ? OR a.ref_no LIKE ? OR a.mobile LIKE ?)'); p.push(q, q, q, q); }
  const rows = all(`${APP_SQL} WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC, a.id DESC LIMIT 500`, ...p).map((a) => ({ ...a, label: STATUS_LABEL[a.status] }));
  res.json({ rows });
}));

r.get('/applications/stats', ah((req, res) => {
  const bs = branchSql(req, 'a.branch_id');
  const by = Object.fromEntries(STATUSES.map((x) => [x, 0]));
  for (const x of all(`SELECT a.status, COUNT(*) n FROM admission_applications a WHERE ${bs.sql} GROUP BY a.status`, ...bs.params)) by[x.status] = x.n;
  const total = Object.values(by).reduce((a, b) => a + b, 0);
  const week = get(`SELECT COUNT(*) n FROM admission_applications a WHERE ${bs.sql} AND a.created_at >= datetime('now','-7 day')`, ...bs.params).n;
  const upcoming = all(`SELECT a.id, a.ref_no, a.applicant_name, a.applying_class, a.interview_at FROM admission_applications a WHERE ${bs.sql} AND a.status = 'interview' AND a.interview_at IS NOT NULL ORDER BY a.interview_at LIMIT 8`, ...bs.params);
  const seats = all(SESSION_SQL + ' ORDER BY a.starts_on DESC LIMIT 12').map(presentSession).map((x) => ({ id: x.id, name: x.name, phase: x.phase, seats: x.seats, admitted: x.admitted, offered: get("SELECT COUNT(*) n FROM admission_applications WHERE session_id = ? AND status = 'offered'", x.id).n, applications: get('SELECT COUNT(*) n FROM admission_applications WHERE session_id = ?', x.id).n }));
  res.json({ by_status: by, total, last_7_days: week, conversion: total ? Math.round((by.admitted / total) * 100) : 0, upcoming_interviews: upcoming, sessions: seats });
}));

r.get('/portal', ah((_req, res) => res.json({ instructions: getSetting('admission_instructions', ''), fee_note: getSetting('admission_fee_note', ''), online_open: getSetting('admission_online', '1') !== '0' })));
r.put('/portal', ah((req, res) => {
  const b = req.body;
  if (b.instructions !== undefined) setSetting('admission_instructions', str(b.instructions, 'Instructions', { required: false, max: 1500 }) || '');
  if (b.fee_note !== undefined) setSetting('admission_fee_note', str(b.fee_note, 'Fee note', { required: false, max: 300 }) || '');
  if (b.online_open !== undefined) setSetting('admission_online', flag(b.online_open) ? '1' : '0');
  res.json({ instructions: getSetting('admission_instructions', ''), fee_note: getSetting('admission_fee_note', ''), online_open: getSetting('admission_online', '1') !== '0' });
}));

r.get('/applications/:id', ah((req, res) => res.json(withHistory(loadApp(req.params.id)))));

// The office enters an application taken at the counter or over the phone.
r.post('/applications', docsUpload, ah((req, res) => {
  const v = applicationFields(req.body);
  const sessionId = int(req.body.session_id, 'Session', { required: false, min: 1 });
  if (sessionId && !loadSession(sessionId)) throw bad('Admission session does not exist');
  const docs = prepareDocs(req.files, [].concat(req.body.doc_kinds || []));
  const source = oneOf(req.body.source || 'walk_in', ['walk_in', 'phone', 'online'], 'Source');
  const id = tx(() => {
    const ref = nextSeq('application', `APP${new Date().getFullYear()}`, 4);
    const aid = run(`INSERT INTO admission_applications(ref_no, session_id, branch_id, applying_class, applicant_name, dob, gender, blood_group, guardian_name, relation, mobile, alt_mobile, email, address, previous_school, previous_class, message, source, fee_paid)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, ref, sessionId, pickBranch(req, req.body), v.applying_class, v.applicant_name, v.dob, v.gender, v.blood_group, v.guardian_name, v.relation, v.mobile, v.alt_mobile, v.email, v.address, v.previous_school, v.previous_class, v.message, source, flag(req.body.fee_paid)).lastInsertRowid;
    addEvent(aid, 'new', `Application entered at the office (${source.replace('_', ' ')})`, { by: req.user.name });
    storeDocs(aid, docs); return aid;
  });
  const a = loadApp(id); const m = MESSAGES.received(a); tellGuardian(a, m[0], m[1]);
  audit(req, 'create_application', 'admission_application', id);
  res.status(201).json(withHistory(a));
}));

r.put('/applications/:id', ah((req, res) => {
  const a = loadApp(req.params.id);
  if (a.status === 'admitted') throw bad('This child is already admitted. Edit the student record instead.');
  const v = applicationFields({ ...a, ...req.body });
  const sessionId = req.body.session_id === undefined ? a.session_id : int(req.body.session_id, 'Session', { required: false, min: 1 });
  if (sessionId && !loadSession(sessionId)) throw bad('Admission session does not exist');
  const note = req.body.internal_note === undefined ? a.internal_note : str(req.body.internal_note, 'Internal note', { required: false, max: 1000 });
  run(`UPDATE admission_applications SET ${COLS.map((c) => `${c} = ?`).join(', ')}, session_id = ?, internal_note = ?, fee_paid = ?, updated_at = datetime('now') WHERE id = ?`,
    ...COLS.map((c) => v[c]), sessionId, note, req.body.fee_paid === undefined ? a.fee_paid : flag(req.body.fee_paid), a.id);
  audit(req, 'update_application', 'admission_application', a.id);
  res.json(withHistory(loadApp(a.id)));
}));

r.post('/applications/:id/status', ah((req, res) => {
  const a = loadApp(req.params.id);
  const to = oneOf(req.body.status, STATUSES, 'Status');
  if (to === 'admitted') throw bad('Use "Admit" to enrol the child; it creates the student record.');
  if (!NEXT[a.status].includes(to)) throw bad(`An application that is "${STATUS_LABEL[a.status]}" cannot move to "${STATUS_LABEL[to]}".`);
  const note = str(req.body.note, 'Note', { required: false, max: 400 });
  let interview = a.interview_at;
  if (to === 'interview') {
    interview = str(req.body.interview_at, 'Interview date and time', { max: 20 });
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(interview)) throw bad('Interview time must look like 2027-03-04T10:30');
  }
  tx(() => {
    run("UPDATE admission_applications SET status = ?, interview_at = ?, updated_at = datetime('now') WHERE id = ?", to, to === 'interview' ? interview : a.interview_at, a.id);
    addEvent(a.id, to, note || (to === 'interview' ? `Interview on ${interview.replace('T', ' ')}` : null), { by: req.user.name });
  });
  const fresh = loadApp(a.id); const m = MESSAGES[to]?.(fresh);
  if (m && req.body.notify !== false) tellGuardian(fresh, m[0], m[1]);
  audit(req, 'application_status', 'admission_application', a.id, { from: a.status, to });
  res.json(withHistory(fresh));
}));

r.post('/applications/:id/note', ah((req, res) => {
  const a = loadApp(req.params.id);
  const note = str(req.body.note, 'Note', { max: 500 });
  addEvent(a.id, a.status, note, { by: req.user.name, pub: req.body.visible_to_parent ? 1 : 0 });
  res.status(201).json(withHistory(loadApp(a.id)));
}));

// Enrol the child: creates the student, the student's login and the parent's login.
r.post('/applications/:id/admit', ah(async (req, res) => {
  const { createStudentRecord } = await import('./students.js');
  const a = loadApp(req.params.id);
  if (!['new', 'shortlisted', 'interview', 'offered'].includes(a.status)) throw bad(`An application that is "${STATUS_LABEL[a.status]}" cannot be admitted.`);
  const classId = int(req.body.class_id, 'Class and section', { min: 1 });
  const cls = get('SELECT id, name, section, capacity FROM classes WHERE id = ?', classId); if (!cls) throw bad('Class does not exist');
  if (cls.capacity && get("SELECT COUNT(*) n FROM students WHERE class_id = ? AND status = 'active'", classId).n >= cls.capacity && !req.body.override) throw conflict(`Class ${cls.name}-${cls.section} is full (${cls.capacity} students). Choose another section, or admit anyway.`);
  if (a.session_id && !req.body.override) { const sess = presentSession(loadSession(a.session_id)); if (sess.is_full) throw conflict(`Admission session "${sess.name}" is full. Admit anyway to go over the seats.`); }
  if (get('SELECT 1 x FROM students WHERE mobile = ? AND lower(name) = lower(?)', a.mobile, a.applicant_name)) throw conflict('A student with this name and mobile number already exists.');
  const out = tx(() => {
    const created = createStudentRecord(req, {
      name: a.applicant_name, mobile: a.mobile, dob: a.dob, gender: a.gender, blood_group: a.blood_group, address: a.address, guardian_name: a.guardian_name, relation: a.relation,
      class_id: classId, roll_no: req.body.roll_no, admission_no: req.body.admission_no, admission_session_id: a.session_id, create_login: true, create_parent: true,
    }, { skipSessionCheck: true });
    run("UPDATE admission_applications SET status = 'admitted', student_id = ?, updated_at = datetime('now') WHERE id = ?", created.id, a.id);
    addEvent(a.id, 'admitted', `Admitted to ${cls.name}-${cls.section}, admission no. ${created.admission_no}`, { by: req.user.name });
    return created;
  });
  const fresh = loadApp(a.id); const m = MESSAGES.admitted(fresh); tellGuardian(fresh, m[0], m[1]);
  audit(req, 'admit_application', 'admission_application', a.id, { student_id: out.id });
  res.status(201).json({ ...out, class_label: `${cls.name}-${cls.section}`, application: withHistory(fresh) });
}));

r.post('/applications/:id/docs', docsUpload, ah((req, res) => {
  const a = loadApp(req.params.id);
  if ((req.files || []).length === 0) throw bad('Choose a document to upload');
  if (a.docs + req.files.length > 8) throw bad('An application can hold at most 8 documents');
  storeDocs(a.id, prepareDocs(req.files, [].concat(req.body.doc_kinds || [])));
  res.status(201).json(withHistory(loadApp(a.id)));
}));
r.get('/applications/:id/docs/:docId', ah((req, res) => {
  const d = get('SELECT * FROM application_docs WHERE id = ? AND application_id = ?', req.params.docId, req.params.id); if (!d) throw notFound('Document not found');
  const f = docFile(d); if (!f) throw notFound('The file is missing');
  res.setHeader('Content-Type', d.mime); res.setHeader('Content-Disposition', `inline; filename="${d.original_name.replace(/"/g, '')}"`); res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(f).pipe(res);
}));
r.delete('/applications/:id/docs/:docId', ah((req, res) => {
  const d = get('SELECT * FROM application_docs WHERE id = ? AND application_id = ?', req.params.docId, req.params.id); if (!d) throw notFound('Document not found');
  const f = docFile(d); if (f) fs.rmSync(f, { force: true });
  run('DELETE FROM application_docs WHERE id = ?', d.id); res.json({ ok: true });
}));
r.delete('/applications/:id', ah((req, res) => {
  const a = loadApp(req.params.id);
  if (a.status === 'admitted') throw bad('Admitted applications are kept as a record and cannot be deleted.');
  removeDocFiles(a.id); run('DELETE FROM admission_applications WHERE id = ?', a.id);
  audit(req, 'delete_application', 'admission_application', a.id); res.json({ ok: true });
}));
r.get('/doc-kinds', (_req, res) => res.json({ rows: DOC_KINDS }));

export default r;
