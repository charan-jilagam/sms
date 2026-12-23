import { Router } from 'express';
import { get, all, run } from '../db/index.js';
import { ah, bad, notFound, str, int, date, oneOf } from '../utils/http.js';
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

export default r;
