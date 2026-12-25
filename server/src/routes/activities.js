import { Router } from 'express';
import { get, all, run, tx, nextSeq } from '../db/index.js';
import { ah, bad, notFound, forbidden, conflict, str, num, int, date, oneOf, today, money, mobile as vMobile } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import { notifyFamily } from '../utils/notify.js';
import { visibleStudents, childIds } from '../utils/access.js';
import { branchSql, branchOf } from '../utils/branch.js';
import { branding } from '../utils/brand.js';
import { amountInWords } from '../utils/words.js';
import { sendRows } from '../utils/csv.js';

/**
 * Extracurricular activities (Skating, Cricket ...). School students pay the monthly fee through a normal fee invoice;
 * outsiders (children from outside the school) have their own dues and receipts here.
 */
const r = Router();
r.use(authenticate);
const staff = requireRole('admin', 'finance');
const METHODS = ['cash', 'upi', 'card', 'netbanking', 'cheque'];
const monthOk = (m) => { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(m))) throw bad('Month must be YYYY-MM'); return m; };

r.get('/', ah((req, res) => {
  res.json({ rows: all(`SELECT a.*, (SELECT COUNT(*) FROM activity_enrollments e WHERE e.activity_id = a.id AND e.status='active' AND e.is_outsider = 0) AS students,
      (SELECT COUNT(*) FROM activity_enrollments e WHERE e.activity_id = a.id AND e.status='active' AND e.is_outsider = 1) AS outsiders,
      (SELECT COALESCE(SUM(monthly_fee),0) FROM activity_enrollments e WHERE e.activity_id = a.id AND e.status='active') AS monthly_expected
    FROM activities a ${['admin', 'finance'].includes(req.user.role) ? '' : "WHERE a.status = 'active'"} ORDER BY a.status, a.name`) });
}));
const actBody = (b, ex = {}) => { const m = { ...ex, ...b }; return { name: str(m.name, 'Activity', { max: 60 }), category: oneOf(m.category || 'sports', ['sports', 'arts', 'other'], 'category'), student_fee: num(m.student_fee ?? 0, 'Student fee', { min: 0 }), outsider_fee: num(m.outsider_fee ?? 0, 'Outsider fee', { min: 0 }),
  coach: str(m.coach_name ?? null, 'Coach', { required: false, max: 60 }), schedule: str(m.schedule ?? null, 'Schedule', { required: false, max: 100 }), capacity: m.capacity === '' || m.capacity == null ? null : int(m.capacity, 'Capacity', { min: 1, max: 1000 }) }; };
r.post('/', requireRole('admin'), ah((req, res) => {
  const v = actBody(req.body); if (get('SELECT 1 x FROM activities WHERE name = ?', v.name)) throw conflict('An activity with this name already exists');
  const id = run('INSERT INTO activities(name, category, student_fee, outsider_fee, coach_name, schedule, capacity) VALUES (?,?,?,?,?,?,?)', v.name, v.category, v.student_fee, v.outsider_fee, v.coach, v.schedule, v.capacity).lastInsertRowid;
  audit(req, 'create_activity', 'activity', id); res.status(201).json({ id });
}));
r.put('/:id', requireRole('admin'), ah((req, res) => {
  const ex = get('SELECT * FROM activities WHERE id = ?', req.params.id); if (!ex) throw notFound(); const v = actBody(req.body, ex);
  if (get('SELECT 1 x FROM activities WHERE name = ? AND id <> ?', v.name, ex.id)) throw conflict('An activity with this name already exists');
  run('UPDATE activities SET name=?, category=?, student_fee=?, outsider_fee=?, coach_name=?, schedule=?, capacity=?, status=? WHERE id=?', v.name, v.category, v.student_fee, v.outsider_fee, v.coach, v.schedule, v.capacity, oneOf(req.body.status ?? ex.status, ['active', 'inactive'], 'status'), ex.id);
  res.json({ ok: true });   // fees already agreed with each member are kept; a new fee applies to new members
}));

// ------------------------------------------------------------------ members
const roster = (aid) => all(`SELECT e.*, COALESCE(s.name, e.participant_name) AS name, s.admission_no, c.name || '-' || c.section AS class_label, COALESCE(s.mobile, e.participant_mobile) AS mobile
    FROM activity_enrollments e LEFT JOIN students s ON s.id = e.student_id LEFT JOIN classes c ON c.id = s.class_id WHERE e.activity_id = ? ORDER BY e.status, e.is_outsider, name`, aid);
r.get('/:id/roster', staff, ah((req, res) => { const a = get('SELECT * FROM activities WHERE id = ?', req.params.id); if (!a) throw notFound(); res.json({ activity: a, rows: roster(a.id) }); }));
r.post('/:id/enroll', staff, ah((req, res) => {
  const a = get('SELECT * FROM activities WHERE id = ?', req.params.id); if (!a) throw notFound(); if (a.status !== 'active') throw conflict('This activity is inactive');
  const outsider = !!req.body.is_outsider; const joined = date(req.body.joined_on || today(), 'Joining date');
  const used = get("SELECT COUNT(*) n FROM activity_enrollments WHERE activity_id = ? AND status = 'active'", a.id).n;
  if (a.capacity && used >= a.capacity) throw conflict(`${a.name} is full (${a.capacity})`);
  let sid = null, pname = null, pmob = null;
  if (outsider) { pname = str(req.body.participant_name, 'Participant name', { max: 80 }); pmob = vMobile(req.body.participant_mobile || null, 'Mobile', { required: false }); }
  else { sid = int(req.body.student_id, 'student'); if (!get("SELECT 1 x FROM students WHERE id = ? AND status = 'active'", sid)) throw notFound('Active student not found'); }
  if (!outsider && get("SELECT 1 x FROM activity_enrollments WHERE activity_id = ? AND student_id = ? AND status = 'active'", a.id, sid)) throw conflict('Already enrolled');
  if (outsider && pmob && get("SELECT 1 x FROM activity_enrollments WHERE activity_id = ? AND participant_mobile = ? AND is_outsider = 1 AND status = 'active'", a.id, pmob)) throw conflict('This mobile number is already enrolled');
  const fee = num(req.body.monthly_fee ?? (outsider ? a.outsider_fee : a.student_fee), 'Monthly fee', { min: 0 });
  const id = run('INSERT INTO activity_enrollments(activity_id, student_id, participant_name, participant_mobile, is_outsider, monthly_fee, joined_on, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?)',
    a.id, sid, pname, pmob, outsider ? 1 : 0, fee, joined, str(req.body.notes ?? null, 'Notes', { required: false, max: 200 }), req.user.id).lastInsertRowid;
  if (sid) notifyFamily(sid, { title: `Joined ${a.name}`, body: fee ? `Monthly fee ${fee}` : null, kind: 'activity', link: '/activities' });
  audit(req, 'enroll_activity', 'activity', a.id, { enrollment: id, outsider }); res.status(201).json({ id });
}));
r.post('/enrollments/:id/leave', staff, ah((req, res) => {
  const e = get('SELECT * FROM activity_enrollments WHERE id = ?', req.params.id); if (!e) throw notFound(); if (e.status === 'left') throw conflict('Already left');
  const on = date(req.body.left_on || today(), 'Leaving date'); if (on < e.joined_on) throw bad('Leaving date is before the joining date');
  run("UPDATE activity_enrollments SET status = 'left', left_on = ? WHERE id = ?", on, e.id); audit(req, 'leave_activity', 'activity', e.activity_id, { enrollment: e.id }); res.json({ ok: true });
}));

// ------------------------------------------------------------------ monthly dues
/** One due per active member for the month (a member who joined later or already left gets none). Safe to run twice. */
export function generateActivityDues(month) {
  const first = `${month}-01`, last = `${month}-31`; let made = 0, invoices = 0;
  for (const e of all(`SELECT e.*, a.name AS activity FROM activity_enrollments e JOIN activities a ON a.id = e.activity_id
      WHERE a.status = 'active' AND e.joined_on <= ? AND (e.left_on IS NULL OR e.left_on >= ?) AND e.monthly_fee > 0`, last, first)) {
    if (get('SELECT 1 x FROM activity_dues WHERE enrollment_id = ? AND month = ?', e.id, month)) continue;
    let invId = null;
    if (!e.is_outsider) {
      invId = run('INSERT INTO invoices(invoice_no, student_id, description, amount, due_date, period_label) VALUES (?,?,?,?,?,?)', nextSeq('invoice', 'INV', 5), e.student_id, `${e.activity} fee - ${month}`, e.monthly_fee, `${month}-10`, `act:${e.activity_id}:${month}`).lastInsertRowid;
      invoices++;
    }
    run('INSERT INTO activity_dues(enrollment_id, month, invoice_id, amount) VALUES (?,?,?,?)', e.id, month, invId, e.monthly_fee); made++;
  }
  return { dues: made, invoices };
}
r.post('/dues/generate', staff, ah((req, res) => {
  const month = monthOk(req.body.month || today().slice(0, 7)); const out = tx(() => generateActivityDues(month));
  audit(req, 'generate_activity_dues', 'activity', null, { month, ...out }); res.json({ month, ...out });
}));
const DUES = `SELECT d.id, d.month, d.amount, e.id AS enrollment_id, e.is_outsider, a.id AS activity_id, a.name AS activity, COALESCE(s.name, e.participant_name) AS name, COALESCE(s.mobile, e.participant_mobile) AS mobile, s.admission_no,
    d.invoice_id, inv.invoice_no,
    CASE WHEN d.invoice_id IS NOT NULL THEN COALESCE((SELECT b.paid FROM v_invoice_balance b WHERE b.invoice_id = d.invoice_id), 0) ELSE d.paid END AS paid,
    CASE WHEN d.invoice_id IS NOT NULL THEN COALESCE((SELECT b.status FROM v_invoice_balance b WHERE b.invoice_id = d.invoice_id), 'unpaid') ELSE d.status END AS status
  FROM activity_dues d JOIN activity_enrollments e ON e.id = d.enrollment_id JOIN activities a ON a.id = e.activity_id LEFT JOIN students s ON s.id = e.student_id LEFT JOIN invoices inv ON inv.id = d.invoice_id`;
r.get('/dues', staff, ah((req, res) => {
  const where = ['1=1']; const p = [];
  if (req.query.month) { where.push('d.month = ?'); p.push(monthOk(req.query.month)); }
  if (req.query.activity_id) { where.push('a.id = ?'); p.push(Number(req.query.activity_id)); }
  if (req.query.outsider === '1') where.push('e.is_outsider = 1'); else if (req.query.outsider === '0') where.push('e.is_outsider = 0');
  let rows = all(`${DUES} WHERE ${where.join(' AND ')} ORDER BY d.month DESC, a.name, name LIMIT 1000`, ...p).map((x) => ({ ...x, paid: money(x.paid), balance: money(x.amount - x.paid) }));
  if (req.query.status === 'pending') rows = rows.filter((x) => x.balance > 0.005 && x.status !== 'waived'); else if (req.query.status) rows = rows.filter((x) => x.status === req.query.status);
  if (req.query.format === 'csv') return sendRows(req, res, rows.map(({ id, enrollment_id, activity_id, invoice_id, ...x }) => x), 'activity-dues');
  res.json({ rows, totals: { amount: money(rows.reduce((a, b) => a + b.amount, 0)), paid: money(rows.reduce((a, b) => a + b.paid, 0)), balance: money(rows.reduce((a, b) => a + (b.status === 'waived' ? 0 : b.balance), 0)) } });
}));
// Outsiders pay here; a school student's activity fee is collected like any other fee (Fees > Collect).
r.post('/dues/:id/pay', staff, ah((req, res) => {
  const d = get('SELECT d.*, e.is_outsider FROM activity_dues d JOIN activity_enrollments e ON e.id = d.enrollment_id WHERE d.id = ?', req.params.id); if (!d) throw notFound();
  if (!d.is_outsider) throw bad('This is a school student: collect it from Fees using its invoice.');
  if (d.status === 'waived') throw conflict('This due was waived');
  const amt = money(num(req.body.amount ?? d.amount - d.paid, 'Amount', { min: 0.01 })); const bal = money(d.amount - d.paid);
  if (bal <= 0.005) throw bad('Already paid in full'); if (amt > bal + 0.005) throw bad(`Amount exceeds the balance (${bal})`);
  const out = tx(() => {
    const id = run('INSERT INTO activity_payments(receipt_no, due_id, enrollment_id, amount, method, reference, collected_by) VALUES (?,?,?,?,?,?,?)', nextSeq('activity-receipt', 'ACT', 4), d.id, d.enrollment_id, amt, oneOf(req.body.method || 'cash', METHODS, 'method'), str(req.body.reference ?? null, 'Reference', { required: false, max: 80 }), req.user.id).lastInsertRowid;
    const paid = money(d.paid + amt); run('UPDATE activity_dues SET paid = ?, status = ? WHERE id = ?', paid, paid >= d.amount - 0.005 ? 'paid' : 'partial', d.id);
    return get('SELECT * FROM activity_payments WHERE id = ?', id);
  });
  audit(req, 'activity_payment', 'activity_due', d.id, { amount: amt }); res.status(201).json({ payment: out });
}));
r.post('/dues/:id/waive', requireRole('admin'), ah((req, res) => {
  const d = get('SELECT * FROM activity_dues WHERE id = ?', req.params.id); if (!d) throw notFound(); if (d.invoice_id) throw bad('Use a concession or discount on the invoice for school students');
  if (d.paid > 0) throw conflict('Payments exist for this due'); run("UPDATE activity_dues SET status = 'waived' WHERE id = ?", d.id); audit(req, 'waive_activity_due', 'activity_due', d.id); res.json({ ok: true });
}));
r.get('/receipt/:id', staff, ah((req, res) => {
  const p = get(`SELECT p.*, d.month, a.name AS activity, e.participant_name, e.participant_mobile, u.name AS collected_by_name FROM activity_payments p JOIN activity_dues d ON d.id = p.due_id JOIN activity_enrollments e ON e.id = p.enrollment_id JOIN activities a ON a.id = e.activity_id LEFT JOIN users u ON u.id = p.collected_by WHERE p.id = ?`, req.params.id);
  if (!p) throw notFound('Receipt not found');
  const due = get('SELECT * FROM activity_dues WHERE id = ?', p.due_id);
  const paidUpTo = get('SELECT COALESCE(SUM(amount),0) n FROM activity_payments WHERE due_id = ? AND id <= ?', p.due_id, p.id).n;   // balance as it stood after THIS payment
  res.json({ payment: p, brand: branding(branchOf(req.branchId || 1)), amount_in_words: amountInWords(p.amount), balance: money(due.amount - paidUpTo) });
}));
r.get('/dues/:id/payments', staff, ah((req, res) => res.json({ rows: all('SELECT * FROM activity_payments WHERE due_id = ? ORDER BY id', req.params.id) })));

// parents / students: what is my child enrolled in
r.get('/mine', requireRole('parent', 'student'), ah((req, res) => {
  const ids = childIds(req.user); if (!ids.length) return res.json({ rows: [] });
  res.json({ rows: all(`SELECT e.id, e.status, e.monthly_fee, e.joined_on, a.name AS activity, a.coach_name, a.schedule, s.name AS student_name FROM activity_enrollments e JOIN activities a ON a.id = e.activity_id JOIN students s ON s.id = e.student_id
    WHERE e.student_id IN (${ids.map(() => '?').join(',')}) ORDER BY e.status, a.name`, ...ids) });
}));
// a student's own activities (admin / class teacher view)
r.get('/student/:studentId', ah((req, res) => {
  const vis = visibleStudents(req.user); if (!get(`SELECT 1 x FROM students s WHERE s.id = ? AND ${vis.sql}`, req.params.studentId, ...vis.params)) throw forbidden();
  res.json({ rows: all(`SELECT e.id, e.status, e.monthly_fee, e.joined_on, e.left_on, a.name AS activity, a.schedule FROM activity_enrollments e JOIN activities a ON a.id = e.activity_id WHERE e.student_id = ? ORDER BY e.status, a.name`, req.params.studentId) });
}));

export default r;
