import { Router } from 'express';
import { get, all, run, tx } from '../db/index.js';
import { ah, bad, notFound, forbidden, conflict, str, num, int, date, oneOf, today, money } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import { notifyFamily } from '../utils/notify.js';
import { studentAccess, canManage, visibleStudents, ownClassOrAdmin } from '../utils/access.js';
import { branchSql, pickBranch } from '../utils/branch.js';

/** Child care: medical details, nutrition, height / weight tracking and medical camp records. */
const r = Router();
r.use(authenticate);
r.use((req, _res, next) => (['finance', 'driver'].includes(req.user.role) ? next(forbidden('Health records are not available to your role')) : next()));
const bmiOf = (h, w) => (h && w ? Math.round((w / ((h / 100) ** 2)) * 10) / 10 : null);

function profile(studentId) {
  const health = get('SELECT * FROM student_health WHERE student_id = ?', studentId) || null;
  const measurements = all('SELECT * FROM health_measurements WHERE student_id = ? ORDER BY measured_on DESC LIMIT 60', studentId);
  const camps = all(`SELECT m.*, c.name AS camp_name, c.camp_date, c.doctor_name AS camp_doctor FROM medical_camp_records m JOIN medical_camps c ON c.id = m.camp_id WHERE m.student_id = ? ORDER BY c.camp_date DESC`, studentId);
  const latest = { height_cm: measurements.find((x) => x.height_cm)?.height_cm ?? null, weight_kg: measurements.find((x) => x.weight_kg)?.weight_kg ?? null };
  latest.bmi = bmiOf(latest.height_cm, latest.weight_kg);
  const flags = [];
  if (health?.allergies) flags.push(`Allergy: ${health.allergies}`); if (health?.conditions) flags.push(`Condition: ${health.conditions}`);
  if (camps.some((c) => c.follow_up && (!c.follow_up_date || c.follow_up_date >= today()))) flags.push('Medical follow-up pending');
  return { health, measurements, camps, latest, flags };
}
r.get('/students/:id', ah((req, res) => {
  const { student, level } = studentAccess(req.user, req.params.id);
  res.json({ student: { id: student.id, name: student.name, admission_no: student.admission_no, dob: student.dob, blood_group: student.blood_group, class_id: student.class_id }, can_edit: canManage(level), ...profile(student.id) });
}));
const T = (v, n, max = 300) => str(v ?? null, n, { required: false, max });
r.put('/students/:id/health', ah((req, res) => {
  const { student, level } = studentAccess(req.user, req.params.id);
  if (!canManage(level)) throw forbidden('Only the school office or the class teacher can update health details');
  const b = req.body;
  const v = { conditions: T(b.conditions, 'Conditions'), allergies: T(b.allergies, 'Allergies'), medications: T(b.medications, 'Medications'), vision: T(b.vision, 'Vision', 100), hearing: T(b.hearing, 'Hearing', 100),
    diet: oneOf(b.diet || null, ['veg', 'non_veg', 'egg', 'vegan'], 'Diet', { required: false }), nutrition_notes: T(b.nutrition_notes, 'Nutrition notes', 500), doctor_name: T(b.doctor_name, 'Doctor', 100), doctor_phone: T(b.doctor_phone, 'Doctor phone', 20),
    emergency_contact: T(b.emergency_contact, 'Emergency contact', 100), emergency_phone: T(b.emergency_phone, 'Emergency phone', 20), insurance_no: T(b.insurance_no, 'Insurance no', 60), notes: T(b.notes, 'Notes', 500) };
  const cols = Object.keys(v);
  run(`INSERT INTO student_health(student_id, ${cols.join(', ')}, updated_by, updated_at) VALUES (?, ${cols.map(() => '?').join(', ')}, ?, datetime('now'))
    ON CONFLICT(student_id) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}, updated_by = excluded.updated_by, updated_at = excluded.updated_at`, student.id, ...cols.map((c) => v[c]), req.user.id);
  audit(req, 'update_student_health', 'student', student.id); res.json({ ok: true });
}));

// ------------------------------------------------------------------ height / weight
function saveMeasurement(studentId, b, userId) {
  const on = date(b.measured_on || today(), 'Measured on'); if (on > today()) throw bad('Measurement date cannot be in the future');
  const h = num(b.height_cm ?? null, 'Height (cm)', { required: false, min: 30, max: 250 }), w = num(b.weight_kg ?? null, 'Weight (kg)', { required: false, min: 2, max: 250 });
  if (h === null && w === null) throw bad('Enter a height or a weight');
  run(`INSERT INTO health_measurements(student_id, measured_on, height_cm, weight_kg, bmi, notes, recorded_by) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(student_id, measured_on) DO UPDATE SET height_cm = COALESCE(excluded.height_cm, height_cm), weight_kg = COALESCE(excluded.weight_kg, weight_kg), notes = COALESCE(excluded.notes, notes), recorded_by = excluded.recorded_by`, studentId, on, h, w, bmiOf(h, w), T(b.notes, 'Notes', 200), userId);
  run('UPDATE health_measurements SET bmi = CASE WHEN height_cm IS NOT NULL AND weight_kg IS NOT NULL THEN ROUND(weight_kg / ((height_cm / 100.0) * (height_cm / 100.0)), 1) END WHERE student_id = ? AND measured_on = ?', studentId, on);
}
r.post('/students/:id/measurements', ah((req, res) => {
  const { student, level } = studentAccess(req.user, req.params.id);
  if (!canManage(level)) throw forbidden('Only the school office or the class teacher can record measurements');
  tx(() => saveMeasurement(student.id, req.body, req.user.id));
  audit(req, 'record_measurement', 'student', student.id); res.status(201).json({ ok: true, ...profile(student.id).latest });
}));
r.delete('/measurements/:id', ah((req, res) => {
  const m = get('SELECT * FROM health_measurements WHERE id = ?', req.params.id); if (!m) throw notFound();
  if (!canManage(studentAccess(req.user, m.student_id).level)) throw forbidden();
  run('DELETE FROM health_measurements WHERE id = ?', m.id); res.json({ ok: true });
}));
// A whole class on one screen (e.g. the monthly height/weight round)
r.post('/classes/:classId/measurements', ah((req, res) => {
  ownClassOrAdmin(req.user, Number(req.params.classId));
  if (req.user.role === 'teacher' && get('SELECT class_teacher_id c FROM classes WHERE id = ?', req.params.classId).c !== req.user.id) throw forbidden('Only the class teacher can record measurements');
  const rows = Array.isArray(req.body.rows) ? req.body.rows : []; if (!rows.length) throw bad('Nothing to save');
  let saved = 0;
  tx(() => { for (const x of rows) {
    if (x.height_cm === '' && x.weight_kg === '' || (x.height_cm == null && x.weight_kg == null)) continue;
    const s = get('SELECT id FROM students WHERE id = ? AND class_id = ?', int(x.student_id, 'student'), req.params.classId); if (!s) throw bad('A student is not in this class');
    saveMeasurement(s.id, { measured_on: req.body.measured_on, height_cm: x.height_cm === '' ? null : x.height_cm, weight_kg: x.weight_kg === '' ? null : x.weight_kg }, req.user.id); saved++;
  } });
  res.json({ ok: true, saved });
}));
r.get('/classes/:classId', ah((req, res) => {
  ownClassOrAdmin(req.user, Number(req.params.classId));
  res.json({ rows: all(`SELECT s.id AS student_id, s.name, s.admission_no, s.roll_no, s.blood_group, h.allergies, h.conditions, h.diet,
      (SELECT height_cm FROM health_measurements m WHERE m.student_id = s.id AND height_cm IS NOT NULL ORDER BY measured_on DESC LIMIT 1) AS height_cm,
      (SELECT weight_kg FROM health_measurements m WHERE m.student_id = s.id AND weight_kg IS NOT NULL ORDER BY measured_on DESC LIMIT 1) AS weight_kg,
      (SELECT measured_on FROM health_measurements m WHERE m.student_id = s.id ORDER BY measured_on DESC LIMIT 1) AS measured_on
    FROM students s LEFT JOIN student_health h ON h.student_id = s.id WHERE s.class_id = ? AND s.status = 'active' ORDER BY s.roll_no, s.name`, req.params.classId).map((x) => ({ ...x, bmi: bmiOf(x.height_cm, x.weight_kg) })) });
}));

// ------------------------------------------------------------------ medical camps
r.get('/camps', ah((req, res) => {
  if (!['admin', 'teacher'].includes(req.user.role)) throw forbidden();
  const bs = branchSql(req, 'c.branch_id');
  res.json({ rows: all(`SELECT c.*, (SELECT COUNT(*) FROM medical_camp_records m WHERE m.camp_id = c.id) AS records, (SELECT COUNT(*) FROM medical_camp_records m WHERE m.camp_id = c.id AND m.follow_up = 1) AS follow_ups
    FROM medical_camps c WHERE ${bs.sql} ORDER BY c.camp_date DESC`, ...bs.params) });
}));
const campBody = (b) => ({ name: str(b.name, 'Camp name', { max: 100 }), camp_date: date(b.camp_date, 'Camp date'), organization: T(b.organization, 'Organisation', 100), doctor_name: T(b.doctor_name, 'Doctor', 100), location: T(b.location, 'Location', 100), notes: T(b.notes, 'Notes', 500) });
r.post('/camps', requireRole('admin'), ah((req, res) => {
  const v = campBody(req.body);
  const id = run('INSERT INTO medical_camps(name, camp_date, organization, doctor_name, location, notes, branch_id, created_by) VALUES (?,?,?,?,?,?,?,?)', v.name, v.camp_date, v.organization, v.doctor_name, v.location, v.notes, pickBranch(req, req.body), req.user.id).lastInsertRowid;
  audit(req, 'create_medical_camp', 'medical_camp', id); res.status(201).json({ id });
}));
r.put('/camps/:id', requireRole('admin'), ah((req, res) => {
  const c = get('SELECT * FROM medical_camps WHERE id = ?', req.params.id); if (!c) throw notFound(); const v = campBody({ ...c, ...req.body });
  run('UPDATE medical_camps SET name=?, camp_date=?, organization=?, doctor_name=?, location=?, notes=? WHERE id=?', v.name, v.camp_date, v.organization, v.doctor_name, v.location, v.notes, c.id); res.json({ ok: true });
}));
r.delete('/camps/:id', requireRole('admin'), ah((req, res) => {
  if (get('SELECT 1 x FROM medical_camp_records WHERE camp_id = ?', req.params.id)) throw conflict('Records exist for this camp');
  run('DELETE FROM medical_camps WHERE id = ?', req.params.id); res.json({ ok: true });
}));
r.get('/camps/:id', ah((req, res) => {
  if (!['admin', 'teacher'].includes(req.user.role)) throw forbidden();
  const c = get('SELECT * FROM medical_camps WHERE id = ?', req.params.id); if (!c) throw notFound();
  const vis = visibleStudents(req.user);
  res.json({ camp: c, records: all(`SELECT m.*, s.name AS student_name, s.admission_no, cl.name || '-' || cl.section AS class_label FROM medical_camp_records m JOIN students s ON s.id = m.student_id LEFT JOIN classes cl ON cl.id = s.class_id
    WHERE m.camp_id = ? AND ${vis.sql} ORDER BY cl.name, s.name`, c.id, ...vis.params) });
}));
r.post('/camps/:id/records', ah((req, res) => {
  const c = get('SELECT * FROM medical_camps WHERE id = ?', req.params.id); if (!c) throw notFound();
  const { student, level } = studentAccess(req.user, int(req.body.student_id, 'student'));
  if (!canManage(level)) throw forbidden('Only the school office or the class teacher can record camp findings');
  const fu = req.body.follow_up ? 1 : 0; const fud = date(req.body.follow_up_date || null, 'Follow-up date', { required: false });
  run(`INSERT INTO medical_camp_records(camp_id, student_id, findings, recommendation, follow_up, follow_up_date, recorded_by) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(camp_id, student_id) DO UPDATE SET findings = excluded.findings, recommendation = excluded.recommendation, follow_up = excluded.follow_up, follow_up_date = excluded.follow_up_date, recorded_by = excluded.recorded_by`,
    c.id, student.id, T(req.body.findings, 'Findings', 600), T(req.body.recommendation, 'Recommendation', 600), fu, fud, req.user.id);
  if (fu) notifyFamily(student.id, { title: 'Medical follow-up advised', body: `${student.name}: please see the health record from "${c.name}".`, kind: 'health', link: '/care' });
  audit(req, 'camp_record', 'student', student.id, { camp: c.id }); res.status(201).json({ ok: true });
}));

export default r;
