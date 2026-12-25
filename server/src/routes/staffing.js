import { Router } from 'express';
import { get, all, run, tx, nextSeq, getSetting } from '../db/index.js';
import { ah, bad, notFound, forbidden, conflict, str, int, date, oneOf, addDays, money } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import { sendRows } from '../utils/csv.js';
import { employeeOfUser } from '../utils/hr.js';
import { branchSql, branchOf } from '../utils/branch.js';
import { branding } from '../utils/brand.js';
import { localParts, localToday, hhmmToMinutes } from '../utils/tz.js';
import { campus, computeDay, recordPunch, rollupDay, shiftOf, isWorkDay, leaveDay, finalizeDay } from '../utils/attendance.js';
import { draftLetter } from '../utils/letters.js';

/** Staff timings, punches, live board, late alerts, monthly attendance and HR letters. Mounted before hr.js on /api/hr. */
const r = Router();
r.use(authenticate);
const admin = requireRole('admin');
const hrStaff = requireRole('admin', 'finance');
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// ------------------------------------------------------------------ shifts (staff timings)
const shiftBody = (b, ex = {}) => {
  const m = { ...ex, ...b };
  const start = String(m.start_time || ''), end = String(m.end_time || '');
  if (!HHMM.test(start) || !HHMM.test(end)) throw bad('Times must look like 08:30');
  if (hhmmToMinutes(end) <= hhmmToMinutes(start)) throw bad('End time must be after the start time');
  const full = int(m.min_full_minutes ?? 360, 'Minutes for a full day', { min: 30, max: 1440 }), half = int(m.min_half_minutes ?? 180, 'Minutes for a half day', { min: 15, max: 1440 });
  if (half > full) throw bad('A half day cannot need more minutes than a full day');
  const days = [...new Set(String(m.work_days ?? '1,2,3,4,5,6').split(',').map((x) => x.trim()).filter((x) => x !== '').map(Number))].sort();
  if (!days.length || days.some((x) => !Number.isInteger(x) || x < 0 || x > 6)) throw bad('Working days must be numbers 0 (Sunday) to 6 (Saturday)');
  return { name: str(m.name, 'Shift name', { max: 60 }), start, end, grace: int(m.grace_minutes ?? 5, 'Grace minutes', { min: 0, max: 120 }), full, half, days: days.join(',') };
};
r.get('/shifts', ah((_req, res) => res.json({ rows: all('SELECT s.*, (SELECT COUNT(*) FROM employees e WHERE e.shift_id = s.id) AS staff FROM staff_shifts s ORDER BY is_default DESC, start_time') })));
r.post('/shifts', admin, ah((req, res) => {
  const v = shiftBody(req.body);
  if (get('SELECT 1 x FROM staff_shifts WHERE lower(name) = lower(?)', v.name)) throw conflict('A shift with this name already exists');
  const id = run('INSERT INTO staff_shifts(name, start_time, end_time, grace_minutes, min_full_minutes, min_half_minutes, work_days) VALUES (?,?,?,?,?,?,?)', v.name, v.start, v.end, v.grace, v.full, v.half, v.days).lastInsertRowid;
  audit(req, 'create_shift', 'staff_shift', id); res.status(201).json({ id });
}));
r.put('/shifts/:id', admin, ah((req, res) => {
  const ex = get('SELECT * FROM staff_shifts WHERE id = ?', req.params.id); if (!ex) throw notFound();
  const v = shiftBody(req.body, ex);
  if (get('SELECT 1 x FROM staff_shifts WHERE lower(name) = lower(?) AND id <> ?', v.name, ex.id)) throw conflict('A shift with this name already exists');
  tx(() => {
    run('UPDATE staff_shifts SET name=?, start_time=?, end_time=?, grace_minutes=?, min_full_minutes=?, min_half_minutes=?, work_days=? WHERE id=?', v.name, v.start, v.end, v.grace, v.full, v.half, v.days, ex.id);
    if (req.body.is_default) { run('UPDATE staff_shifts SET is_default = 0'); run('UPDATE staff_shifts SET is_default = 1 WHERE id = ?', ex.id); }
  });
  audit(req, 'update_shift', 'staff_shift', ex.id); res.json({ ok: true });
}));
r.delete('/shifts/:id', admin, ah((req, res) => {
  const ex = get('SELECT * FROM staff_shifts WHERE id = ?', req.params.id); if (!ex) throw notFound();
  if (ex.is_default) throw conflict('The default shift cannot be deleted. Make another shift the default first.');
  tx(() => { run('UPDATE employees SET shift_id = (SELECT id FROM staff_shifts WHERE is_default = 1) WHERE shift_id = ?', ex.id); run('DELETE FROM staff_shifts WHERE id = ?', ex.id); });
  audit(req, 'delete_shift', 'staff_shift', ex.id); res.json({ ok: true });
}));

// ------------------------------------------------------------------ punches
const dayRows = (empId, d) => all('SELECT id, punched_at, kind, source, confidence, lat, lng, outside_campus, note FROM staff_punches WHERE employee_id = ? AND local_date = ? ORDER BY punched_at', empId, d);
r.get('/punches', hrStaff, ah((req, res) => {
  const d = date(req.query.date || localToday(), 'date');
  const bs = branchSql(req, 'e.branch_id'); const where = ['p.local_date = ?', bs.sql]; const p = [d, ...bs.params];
  if (req.query.employee_id) { where.push('p.employee_id = ?'); p.push(Number(req.query.employee_id)); }
  const rows = all(`SELECT p.*, e.name, e.emp_code, e.type FROM staff_punches p JOIN employees e ON e.id = p.employee_id WHERE ${where.join(' AND ')} ORDER BY p.punched_at DESC, p.id DESC LIMIT 1000`, ...p);
  if (req.query.format === 'csv') return sendRows(req, res, rows.map(({ id, employee_id, local_date, created_by, ...x }) => x), 'punches');
  res.json({ date: d, rows });
}));
// A manual punch (forgotten card, device outage). Needs a note so the correction can be explained later.
r.post('/punches', admin, ah((req, res) => {
  const emp = get('SELECT * FROM employees WHERE id = ?', int(req.body.employee_id, 'employee')); if (!emp) throw notFound('Staff member not found');
  const out = recordPunch({ employeeId: emp.id, at: req.body.at, direction: req.body.direction ? oneOf(req.body.direction, ['in', 'out'], 'direction') : null, source: 'manual', note: str(req.body.note, 'Note', { max: 160 }), createdBy: req.user.id });
  audit(req, 'manual_punch', 'employee', emp.id, { at: out.punch?.punched_at }); res.status(201).json(out);
}));
r.delete('/punches/:id', admin, ah((req, res) => {
  const p = get('SELECT * FROM staff_punches WHERE id = ?', req.params.id); if (!p) throw notFound();
  tx(() => { run('DELETE FROM staff_punches WHERE id = ?', p.id); rollupDay(p.employee_id, p.local_date, { finalize: p.local_date < localToday() }); });
  audit(req, 'delete_punch', 'employee', p.employee_id, { at: p.punched_at }); res.json({ ok: true });
}));

// ------------------------------------------------------------------ live board ("faculty live view")
r.get('/live', hrStaff, ah((req, res) => {
  const now = localParts(); const d = now.date;
  const bs = branchSql(req, 'e.branch_id');
  const types = req.query.type === 'all' ? null : (req.query.type || 'teacher');
  const emps = all(`SELECT e.*, u.status AS login_status FROM employees e LEFT JOIN users u ON u.id = e.user_id WHERE e.status = 'active' AND ${bs.sql} ${types ? 'AND e.type = ?' : ''} ORDER BY e.name`, ...bs.params, ...(types ? [types] : []));
  const rows = emps.map((e) => {
    const shift = shiftOf(e); const day = computeDay(e, d);
    const punches = dayRows(e.id, d); const last = punches[punches.length - 1] || null; const lv = leaveDay(e.id, d);
    const working = isWorkDay(shift, d);
    let state = 'not_in';
    if (!working) state = 'off'; else if (lv && lv.days >= 1) state = 'on_leave'; else if (last?.kind === 'in') state = 'in'; else if (last?.kind === 'out') state = 'out';
    const startMin = hhmmToMinutes(shift.start_time);
    return { employee_id: e.id, name: e.name, emp_code: e.emp_code, designation: e.designation, state, shift: `${shift.start_time}-${shift.end_time}`,
      first_in: day.first_in, last_punch: last ? { at: last.punched_at, kind: last.kind, lat: last.lat, lng: last.lng, outside_campus: !!last.outside_campus, source: last.source } : null,
      worked_minutes: day.worked_minutes, late_minutes: day.late_minutes, is_late: day.late_minutes > shift.grace_minutes,
      not_in_yet_late: state === 'not_in' && now.minutes - startMin > shift.grace_minutes, on_half_leave: !!(lv && lv.days < 1), has_face: !!e.face_enrolled_at };
  });
  const c = (s) => rows.filter((x) => x.state === s).length;
  res.json({ at: now.stamp, date: d, campus: campus(), summary: { total: rows.length, in: c('in'), out: c('out'), not_in: c('not_in'), on_leave: c('on_leave'), off: c('off'), late: rows.filter((x) => x.is_late).length }, rows });
}));

// ------------------------------------------------------------------ late alerts (admin pop-up polls this)
r.get('/alerts', admin, ah((req, res) => {
  const after = Number(req.query.after) || 0;
  const where = ['a.id > ?']; const p = [after];
  if (req.query.unacked === '1') where.push('a.ack_at IS NULL');
  else where.push('a.alert_date >= ?'), p.push(addDays(localToday(), -(Number(req.query.days) || 1)));
  const bs = branchSql(req, 'e.branch_id'); where.push(bs.sql); p.push(...bs.params);
  const rows = all(`SELECT a.*, e.name, e.emp_code FROM staff_alerts a JOIN employees e ON e.id = a.employee_id WHERE ${where.join(' AND ')} ORDER BY a.id LIMIT 100`, ...p);
  res.json({ rows, max_id: get('SELECT COALESCE(MAX(id),0) n FROM staff_alerts').n, threshold_note: 'Alerts are raised when the first check-in is later than the shift grace minutes.' });
}));
r.post('/alerts/:id/ack', admin, ah((req, res) => {
  const a = get('SELECT * FROM staff_alerts WHERE id = ?', req.params.id); if (!a) throw notFound();
  run("UPDATE staff_alerts SET ack_by = ?, ack_at = datetime('now') WHERE id = ? AND ack_at IS NULL", req.user.id, a.id); res.json({ ok: true });
}));
r.post('/alerts/ack-all', admin, ah((req, res) => { const n = run("UPDATE staff_alerts SET ack_by = ?, ack_at = datetime('now') WHERE ack_at IS NULL", req.user.id).changes; res.json({ ok: true, acknowledged: n }); }));

// ------------------------------------------------------------------ attendance reports built from punches
const monthOf = (q) => { const m = String(q || localToday().slice(0, 7)); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw bad('Month must be YYYY-MM'); return m; };
const lastDay = (m) => { const [y, mo] = m.split('-').map(Number); return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`; };
/** Which days of the month are weekly offs or holidays for this shift: the calendar greys them out instead of calling them absences. */
function offDays(shift, month) {
  const n = Number(lastDay(month).slice(8)); const work = String(shift.work_days).split(',').map(Number);
  const hol = all("SELECT title, start_date, COALESCE(end_date, start_date) AS end_date FROM announcements WHERE kind = 'holiday' AND start_date <= ? AND COALESCE(end_date, start_date) >= ?", lastDay(month), `${month}-01`);
  const out = [];
  for (let i = 1; i <= n; i++) {
    const d = `${month}-${String(i).padStart(2, '0')}`; const h = hol.find((x) => x.start_date <= d && x.end_date >= d);
    if (h) out.push({ date: d, off: 'holiday', name: h.title });
    else if (!work.includes(new Date(`${d}T00:00:00Z`).getUTCDay())) out.push({ date: d, off: 'weekly' });
  }
  return out;
}
function monthReport(emp, month) {
  const rows = all('SELECT date, status, source, first_in, last_out, worked_minutes, late_minutes, missed_out FROM staff_attendance WHERE employee_id = ? AND date BETWEEN ? AND ? ORDER BY date', emp.id, `${month}-01`, lastDay(month));
  const shift = shiftOf(emp);
  const sum = { present: 0, half: 0, absent: 0, leave: 0, late_days: 0, worked_minutes: 0 };
  for (const x of rows) {
    if (x.status === 'P') sum.present++; else if (x.status === 'H') sum.half++; else if (x.status === 'A') sum.absent++; else sum.leave++;
    if (x.late_minutes > shift.grace_minutes) sum.late_days++; sum.worked_minutes += x.worked_minutes || 0;
  }
  return { employee: { id: emp.id, name: emp.name, emp_code: emp.emp_code, type: emp.type }, shift: { name: shift.name, start: shift.start_time, end: shift.end_time, grace_minutes: shift.grace_minutes }, summary: { ...sum, worked_hours: money(sum.worked_minutes / 60) }, days: rows, off_days: offDays(shift, month), today: localToday(), joined: emp.join_date || null };
}
r.get('/attendance/monthly', hrStaff, ah((req, res) => {
  const month = monthOf(req.query.month); const bs = branchSql(req, 'e.branch_id');
  const emps = all(`SELECT e.* FROM employees e WHERE e.status = 'active' AND ${bs.sql} ${req.query.type ? 'AND e.type = ?' : ''} ${req.query.employee_id ? 'AND e.id = ?' : ''} ORDER BY e.type, e.name`, ...bs.params, ...(req.query.type ? [req.query.type] : []), ...(req.query.employee_id ? [Number(req.query.employee_id)] : []));
  const rows = emps.map((e) => monthReport(e, month));
  if (req.query.format === 'csv') return sendRows(req, res, rows.map((x) => ({ emp_code: x.employee.emp_code, name: x.employee.name, ...x.summary })), `staff-attendance-${month}`);
  res.json({ month, rows });
}));
// Staff member's own view: today's punches, current state, month so far
r.get('/my/attendance', ah((req, res) => {
  const emp = employeeOfUser(req.user.id); if (!emp) return res.json({ employee: null });
  const month = monthOf(req.query.month); const d = localToday();
  const day = computeDay(emp, d); const punches = dayRows(emp.id, d);
  res.json({ employee: { id: emp.id, name: emp.name, emp_code: emp.emp_code, has_face: !!emp.face_enrolled_at }, today: { date: d, punches, first_in: day.first_in, last_out: day.last_out, worked_minutes: day.worked_minutes, late_minutes: day.late_minutes, state: punches.length ? punches[punches.length - 1].kind : 'not_in' },
    month: monthReport(emp, month) });
}));

// finalize a day by hand (the nightly job does this too)
r.post('/attendance/finalize', admin, ah((req, res) => { const d = date(req.body.date || localToday(), 'date'); const out = finalizeDay(d); audit(req, 'finalize_staff_attendance', 'employee', null, out); res.json(out); }));

// ------------------------------------------------------------------ offer / relieving / experience letters
const docFull = (id) => {
  const doc = get('SELECT * FROM hr_documents WHERE id = ?', id); if (!doc) return null;
  const emp = get('SELECT id, user_id, emp_code, name, designation, department, join_date, branch_id, basic_salary, allowances FROM employees WHERE id = ?', doc.employee_id);
  return { doc: { ...doc, data: doc.data ? JSON.parse(doc.data) : {} }, employee: emp, brand: branding(branchOf(emp.branch_id)) };
};
r.get('/documents', admin, ah((req, res) => {
  const where = ['1=1']; const p = [];
  if (req.query.employee_id) { where.push('d.employee_id = ?'); p.push(Number(req.query.employee_id)); }
  if (req.query.kind) { where.push('d.kind = ?'); p.push(req.query.kind); }
  res.json({ rows: all(`SELECT d.id, d.kind, d.ref_no, d.issued_on, d.title, e.name AS employee_name, e.emp_code FROM hr_documents d JOIN employees e ON e.id = d.employee_id WHERE ${where.join(' AND ')} ORDER BY d.id DESC LIMIT 300`, ...p) });
}));
r.get('/my/documents', ah((req, res) => {
  const emp = employeeOfUser(req.user.id);
  res.json({ rows: emp ? all('SELECT id, kind, ref_no, issued_on, title FROM hr_documents WHERE employee_id = ? ORDER BY id DESC', emp.id) : [] });
}));
/** Draft only (nothing saved): the admin reviews / edits the text, then POST /documents stores it. */
r.post('/documents/draft', admin, ah((req, res) => {
  const emp = get('SELECT * FROM employees WHERE id = ?', int(req.body.employee_id, 'employee')); if (!emp) throw notFound('Staff member not found');
  const kind = oneOf(req.body.kind, ['offer', 'relieving', 'experience'], 'letter type');
  const f = letterFields(req.body);
  res.json({ kind, ...draftLetter(kind, emp, shiftOf(emp), f, branding(branchOf(emp.branch_id))) });
}));
function letterFields(b) {
  return { join_date: date(b.join_date ?? null, 'Joining date', { required: false }), designation: str(b.designation ?? null, 'Designation', { required: false, max: 60 }), probation_months: b.probation_months ? int(b.probation_months, 'Probation', { min: 0, max: 24 }) : 0,
    accept_by: date(b.accept_by ?? null, 'Accept by', { required: false }), last_working_day: date(b.last_working_day ?? null, 'Last working day', { required: false }), resignation_date: date(b.resignation_date ?? null, 'Resignation date', { required: false }) };
}
r.post('/documents', admin, ah((req, res) => {
  const emp = get('SELECT * FROM employees WHERE id = ?', int(req.body.employee_id, 'employee')); if (!emp) throw notFound('Staff member not found');
  const kind = oneOf(req.body.kind, ['offer', 'relieving', 'experience'], 'letter type');
  const f = letterFields(req.body);
  const draft = draftLetter(kind, emp, shiftOf(emp), f, branding(branchOf(emp.branch_id)));
  const title = str(req.body.title ?? draft.title, 'Title', { max: 80 });
  const body = str(req.body.body ?? draft.body, 'Letter text', { max: 8000 });
  const id = tx(() => run('INSERT INTO hr_documents(employee_id, kind, ref_no, issued_on, title, body, data, created_by) VALUES (?,?,?,?,?,?,?,?)',
    emp.id, kind, nextSeq(`hrdoc-${kind}`, { offer: 'OFR', relieving: 'REL', experience: 'EXP' }[kind], 4), date(req.body.issued_on || localToday(), 'Issue date'), title, body, JSON.stringify(f), req.user.id).lastInsertRowid);
  audit(req, 'create_hr_document', 'hr_document', id, { kind, employee_id: emp.id }); res.status(201).json({ id });
}));
r.get('/documents/:id', ah((req, res) => {
  const out = docFull(req.params.id); if (!out) throw notFound('Document not found');
  if (req.user.role !== 'admin' && !(out.employee.user_id && out.employee.user_id === req.user.id)) throw forbidden();
  const { user_id, basic_salary, allowances, ...emp } = out.employee;
  res.json({ ...out, employee: req.user.role === 'admin' ? out.employee : emp });
}));
r.put('/documents/:id', admin, ah((req, res) => {
  const d = get('SELECT * FROM hr_documents WHERE id = ?', req.params.id); if (!d) throw notFound();
  run('UPDATE hr_documents SET title = ?, body = ?, issued_on = ? WHERE id = ?', str(req.body.title ?? d.title, 'Title', { max: 80 }), str(req.body.body ?? d.body, 'Letter text', { max: 8000 }), date(req.body.issued_on || d.issued_on, 'Issue date'), d.id);
  audit(req, 'update_hr_document', 'hr_document', d.id); res.json({ ok: true });
}));
r.delete('/documents/:id', admin, ah((req, res) => {
  const d = get('SELECT * FROM hr_documents WHERE id = ?', req.params.id); if (!d) throw notFound();
  run('DELETE FROM hr_documents WHERE id = ?', d.id); audit(req, 'delete_hr_document', 'hr_document', d.id); res.json({ ok: true });
}));

export default r;
