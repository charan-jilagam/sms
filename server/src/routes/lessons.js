import { Router } from 'express';
import { get, all, run, tx } from '../db/index.js';
import { ah, bad, notFound, forbidden, str, int, date, oneOf, addDays } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import { branchSql, branchOf } from '../utils/branch.js';
import { branding } from '../utils/brand.js';
import { dowOf } from '../utils/tz.js';

/** Period-wise lesson plans. A plan belongs to one slot of the class timetable on one date. */
const r = Router();
r.use(authenticate, requireRole('admin', 'teacher'));
const T = (v, n, max = 600) => str(v ?? null, n, { required: false, max });

function classAccess(user, classId) {
  const c = get('SELECT * FROM classes WHERE id = ?', classId); if (!c) throw notFound('Class not found');
  if (user.role === 'admin') return { c, level: 'admin' };
  if (c.class_teacher_id === user.id) return { c, level: 'ct' };
  if (get('SELECT 1 x FROM class_subjects WHERE class_id = ? AND teacher_id = ?', classId, user.id) || get('SELECT 1 x FROM timetable WHERE class_id = ? AND teacher_id = ?', classId, user.id)) return { c, level: 'teacher' };
  throw forbidden('This class is not assigned to you');
}
const mondayOf = (d) => addDays(d, -((dowOf(d) + 6) % 7));
const SELECT = `SELECT l.*, sub.name AS subject, p.name AS period, p.seq, p.start_time, p.end_time, u.name AS teacher_name FROM lesson_plans l JOIN subjects sub ON sub.id = l.subject_id JOIN periods p ON p.id = l.period_id LEFT JOIN users u ON u.id = l.teacher_id`;

// A week as a grid: every timetable slot of the class with its plan (if any)
r.get('/week', ah((req, res) => {
  const { c, level } = classAccess(req.user, int(req.query.class_id, 'class'));
  const start = mondayOf(date(req.query.date || new Date().toISOString().slice(0, 10), 'date'));
  const periods = all('SELECT * FROM periods WHERE is_break = 0 ORDER BY seq');
  const slots = all(`SELECT t.day, t.period_id, t.subject_id, t.teacher_id, sub.name AS subject, u.name AS teacher_name FROM timetable t JOIN subjects sub ON sub.id = t.subject_id LEFT JOIN users u ON u.id = t.teacher_id WHERE t.class_id = ?`, c.id);
  const plans = all(`${SELECT} WHERE l.class_id = ? AND l.plan_date BETWEEN ? AND ?`, c.id, start, addDays(start, 5));
  const days = [0, 1, 2, 3, 4, 5].map((i) => {
    const d = addDays(start, i);
    return { date: d, day: i + 1, cells: periods.map((p) => {
      const s = slots.find((x) => x.day === i + 1 && x.period_id === p.id);
      const plan = plans.find((x) => x.plan_date === d && x.period_id === p.id) || null;
      return { period_id: p.id, period: p.name, start_time: p.start_time, end_time: p.end_time, slot: s ? { subject_id: s.subject_id, subject: s.subject, teacher_id: s.teacher_id, teacher_name: s.teacher_name } : null, plan,
        can_edit: !!s && (level !== 'teacher' || s.teacher_id === req.user.id) };
    }) };
  });
  res.json({ class: { id: c.id, label: `${c.name}-${c.section}` }, week_start: start, week_end: addDays(start, 5), periods, days });
}));
r.get('/', ah((req, res) => {
  const where = ['1=1']; const p = [];
  if (req.user.role === 'teacher') { where.push('(l.teacher_id = ? OR l.class_id IN (SELECT id FROM classes WHERE class_teacher_id = ?))'); p.push(req.user.id, req.user.id); }
  const bs = branchSql(req, 'c.branch_id'); where.push(bs.sql); p.push(...bs.params);
  if (req.query.class_id) { where.push('l.class_id = ?'); p.push(Number(req.query.class_id)); }
  if (req.query.teacher_id && req.user.role === 'admin') { where.push('l.teacher_id = ?'); p.push(Number(req.query.teacher_id)); }
  if (req.query.from) { where.push('l.plan_date >= ?'); p.push(date(req.query.from, 'from')); } if (req.query.to) { where.push('l.plan_date <= ?'); p.push(date(req.query.to, 'to')); }
  if (req.query.status) { where.push('l.status = ?'); p.push(req.query.status); }
  res.json({ rows: all(`${SELECT} JOIN classes c ON c.id = l.class_id WHERE ${where.join(' AND ')} ORDER BY l.plan_date DESC, p.seq LIMIT 500`, ...p) });
}));
/** Create or update the plan of one slot. The subject and teacher come from the timetable, never from the request. */
r.put('/', ah((req, res) => {
  const b = req.body; const classId = int(b.class_id, 'class'); const { level } = classAccess(req.user, classId);
  const d = date(b.plan_date, 'Date'); const dow = dowOf(d); if (dow === 0) throw bad('Sunday has no periods');
  const periodId = int(b.period_id, 'period'); if (!get('SELECT 1 x FROM periods WHERE id = ? AND is_break = 0', periodId)) throw notFound('Period not found');
  const slot = get('SELECT * FROM timetable WHERE class_id = ? AND day = ? AND period_id = ?', classId, dow, periodId);
  if (!slot) throw bad('There is no lesson in the timetable for this class at that period and day. Add it to the timetable first.');
  if (level === 'teacher' && slot.teacher_id !== req.user.id) throw forbidden('This period is taught by another teacher');
  const topic = str(b.topic, 'Topic', { max: 200 });
  const status = oneOf(b.status || 'planned', ['planned', 'in_progress', 'completed', 'skipped'], 'status');
  run(`INSERT INTO lesson_plans(class_id, subject_id, period_id, plan_date, teacher_id, topic, objectives, activities, resources, assessment, homework, status, remarks)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(class_id, plan_date, period_id) DO UPDATE SET subject_id = excluded.subject_id, teacher_id = excluded.teacher_id, topic = excluded.topic, objectives = excluded.objectives, activities = excluded.activities,
         resources = excluded.resources, assessment = excluded.assessment, homework = excluded.homework, status = excluded.status, remarks = excluded.remarks, updated_at = datetime('now')`,
    classId, slot.subject_id, periodId, d, slot.teacher_id, topic, T(b.objectives, 'Objectives'), T(b.activities, 'Activities'), T(b.resources, 'Resources', 300), T(b.assessment, 'Assessment', 300), T(b.homework, 'Homework', 300), status, T(b.remarks, 'Remarks', 300));
  const row = get(`${SELECT} WHERE l.class_id = ? AND l.plan_date = ? AND l.period_id = ?`, classId, d, periodId);
  audit(req, 'save_lesson_plan', 'lesson_plan', row.id); res.json(row);
}));
r.post('/:id/status', ah((req, res) => {
  const l = get('SELECT * FROM lesson_plans WHERE id = ?', req.params.id); if (!l) throw notFound(); const { level } = classAccess(req.user, l.class_id);
  if (level === 'teacher' && l.teacher_id !== req.user.id) throw forbidden();
  run("UPDATE lesson_plans SET status = ?, remarks = COALESCE(?, remarks), updated_at = datetime('now') WHERE id = ?", oneOf(req.body.status, ['planned', 'in_progress', 'completed', 'skipped'], 'status'), T(req.body.remarks, 'Remarks', 300), l.id); res.json({ ok: true });
}));
r.delete('/:id', ah((req, res) => {
  const l = get('SELECT * FROM lesson_plans WHERE id = ?', req.params.id); if (!l) throw notFound(); const { level } = classAccess(req.user, l.class_id);
  if (level === 'teacher' && l.teacher_id !== req.user.id) throw forbidden();
  run('DELETE FROM lesson_plans WHERE id = ?', l.id); res.json({ ok: true });
}));
// Copy the plans of one week to another (same class), skipping slots that already have a plan
r.post('/copy-week', ah((req, res) => {
  const classId = int(req.body.class_id, 'class'); const { level } = classAccess(req.user, classId);
  const from = mondayOf(date(req.body.from_date, 'From week')), to = mondayOf(date(req.body.to_date, 'To week')); if (from === to) throw bad('Choose a different week');
  let n = 0;
  tx(() => { for (const l of all('SELECT * FROM lesson_plans WHERE class_id = ? AND plan_date BETWEEN ? AND ?', classId, from, addDays(from, 5))) {
    if (level === 'teacher' && l.teacher_id !== req.user.id) continue;
    const nd = addDays(to, (new Date(`${l.plan_date}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 864e5);
    const slot = get('SELECT * FROM timetable WHERE class_id = ? AND day = ? AND period_id = ?', classId, dowOf(nd), l.period_id); if (!slot) continue;
    n += run(`INSERT OR IGNORE INTO lesson_plans(class_id, subject_id, period_id, plan_date, teacher_id, topic, objectives, activities, resources, assessment, homework) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      classId, slot.subject_id, l.period_id, nd, slot.teacher_id, l.topic, l.objectives, l.activities, l.resources, l.assessment, l.homework).changes;
  } });
  res.json({ ok: true, copied: n });
}));
r.get('/print', ah((req, res) => {
  const { c } = classAccess(req.user, int(req.query.class_id, 'class'));
  const from = date(req.query.from || mondayOf(new Date().toISOString().slice(0, 10)), 'from'), to = date(req.query.to || addDays(from, 5), 'to');
  res.json({ class: `${c.name}-${c.section}`, from, to, brand: branding(branchOf(c.branch_id)), rows: all(`${SELECT} WHERE l.class_id = ? AND l.plan_date BETWEEN ? AND ? ORDER BY l.plan_date, p.seq`, c.id, from, to) });
}));

export default r;
