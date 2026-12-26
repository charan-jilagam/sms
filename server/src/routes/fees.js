import { Router } from 'express';
import { get, all, run, tx, nextSeq, getSetting } from '../db/index.js';
import { flushSoon } from '../utils/dispatch.js';
import { ah, bad, notFound, forbidden, conflict, str, int, num, date, oneOf, today, addDays, money, paginate } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import { notifyFamily, notifyAdmins } from '../utils/notify.js';
import { studentAccess, visibleStudents, teacherClasses } from '../utils/access.js';
import { balanceOf, recalcInvoice, recordPayment, instalments, concessionAmount, reapplyConcessions } from '../utils/billing.js';
import { branchSql, branchOf } from '../utils/branch.js';
import { branding } from '../utils/brand.js';
import { amountInWords } from '../utils/words.js';
import { gateway, newOrderRef } from '../utils/gateway.js';
import { sendRows } from '../utils/csv.js';
import { cached } from '../utils/cache.js';

const r = Router();
r.use(authenticate);
const staff = requireRole('admin', 'finance');
const METHODS = ['cash', 'upi', 'card', 'netbanking', 'cheque', 'online'];

// -------------------------------------------------------------- fee structure
r.get('/structures', cached({ ttl: 30 }), ah((req, res) => {
  const where = []; const p = [];
  if (req.query.class_id) { where.push('f.class_id = ?'); p.push(Number(req.query.class_id)); }
  if (!['admin', 'finance'].includes(req.user.role)) {
    const vis = visibleStudents(req.user);
    where.push(`f.class_id IN (SELECT s.class_id FROM students s WHERE ${vis.sql})`); p.push(...vis.params);
    where.push('f.active = 1');
  }
  const bs = branchSql(req, 'c.branch_id'); where.push(bs.sql); p.push(...bs.params);
  res.json({ rows: all(`SELECT f.*, c.name || '-' || c.section AS class_label,
      (SELECT COUNT(*) FROM invoices i WHERE i.structure_id = f.id) AS invoices
    FROM fee_structures f JOIN classes c ON c.id = f.class_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY f.due_date, c.name`, ...p) });
}));

const FREQ = ['once', 'monthly', 'termly'];
const DEFAULT_PERIODS = { once: 1, monthly: 12, termly: 4 };
/** Fee head. frequency: once | monthly (periods = number of months) | termly (periods = number of 3-month terms). `amount` is the amount of ONE instalment. */
function structBody(b) {
  const frequency = oneOf(b.frequency ?? 'once', FREQ, 'frequency');
  const periods = frequency === 'once' ? 1 : int(b.periods ?? DEFAULT_PERIODS[frequency], 'Number of instalments', { min: 1, max: 12 });
  return { class_id: int(b.class_id, 'class'), name: str(b.name, 'Fee head', { max: 80 }), term: str(b.term, 'Term', { required: false, max: 40 }),
    amount: num(b.amount, 'Amount', { min: 0 }), due_date: date(b.due_date, 'Due date'), late: num(b.late_fee_percent ?? null, 'Late fee %', { required: false, min: 0, max: 100 }), frequency, periods };
}
const insertStructure = (v) => run('INSERT INTO fee_structures(class_id, name, term, amount, due_date, late_fee_percent, frequency, periods) VALUES (?,?,?,?,?,?,?,?)',
  v.class_id, v.name, v.term, v.amount, v.due_date, v.late, v.frequency, v.periods).lastInsertRowid;
r.post('/structures', staff, ah((req, res) => {
  const v = structBody(req.body);
  if (!get('SELECT 1 x FROM classes WHERE id = ?', v.class_id)) throw notFound('Class not found');
  const id = insertStructure(v);
  audit(req, 'create_fee_structure', 'fee_structure', id); res.status(201).json({ id });
}));
// One fee plan for many classes at once, e.g. Nursery/LKG/UKG monthly or Class 1-6 term-wise.
r.post('/structures/bulk', staff, ah((req, res) => {
  const ids = Array.isArray(req.body.class_ids) ? req.body.class_ids.map(Number).filter(Number.isInteger) : [];
  const names = Array.isArray(req.body.class_names) ? req.body.class_names.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [];
  if (!ids.length && !names.length) throw bad('Choose the classes this fee applies to');
  const bs = branchSql(req, 'branch_id');
  const classes = all(`SELECT id FROM classes WHERE ${bs.sql} AND (id IN (${ids.map(() => '?').join(',') || 'NULL'}) OR lower(name) IN (${names.map(() => '?').join(',') || 'NULL'}))`, ...bs.params, ...ids, ...names);
  if (!classes.length) throw notFound('No matching classes');
  const created = tx(() => classes.map((c) => insertStructure(structBody({ ...req.body, class_id: c.id }))));
  audit(req, 'create_fee_structures_bulk', 'fee_structure', created[0], { classes: classes.length });
  res.status(201).json({ created: created.length, ids: created });
}));
r.put('/structures/:id', staff, ah((req, res) => {
  const ex = get('SELECT * FROM fee_structures WHERE id = ?', req.params.id); if (!ex) throw notFound();
  const v = structBody({ ...ex, ...req.body });
  const used = get('SELECT COUNT(*) n FROM invoices WHERE structure_id = ?', ex.id).n;
  if (used && (v.frequency !== ex.frequency || v.periods !== ex.periods || v.class_id !== ex.class_id)) throw conflict('Invoices already exist, so the class, frequency and number of instalments can no longer change. Deactivate this fee and create a new one.');
  run('UPDATE fee_structures SET class_id=?, name=?, term=?, amount=?, due_date=?, late_fee_percent=?, frequency=?, periods=?, active=? WHERE id=?',
    v.class_id, v.name, v.term, v.amount, v.due_date, v.late, v.frequency, v.periods, req.body.active === 0 || req.body.active === false ? 0 : 1, ex.id);
  res.json({ ok: true });
}));
r.delete('/structures/:id', staff, ah((req, res) => {
  if (get('SELECT 1 x FROM invoices WHERE structure_id = ?', req.params.id)) throw conflict('Invoices exist for this fee. Deactivate it instead.');
  run('DELETE FROM fee_structures WHERE id = ?', req.params.id); res.json({ ok: true });
}));

// Generate the invoices of a fee head for every active student of the class: one per instalment (safe to run repeatedly).
// body.upto = only the first N instalments (e.g. just this term); concessions are applied automatically.
r.post('/structures/:id/generate', staff, ah((req, res) => {
  const f = get('SELECT * FROM fee_structures WHERE id = ?', req.params.id); if (!f) throw notFound();
  if (!f.active) throw conflict('This fee is inactive');
  let plan = instalments(f);
  if (req.body?.upto !== undefined && req.body.upto !== '') plan = plan.slice(0, int(req.body.upto, 'upto', { min: 1, max: plan.length }));
  const students = all("SELECT id FROM students WHERE class_id = ? AND status = 'active'", f.class_id);
  const createdFor = new Map(); let invoices = 0;
  tx(() => {
    for (const s of students) {
      for (const p of plan) {
        if (get("SELECT 1 x FROM invoices WHERE student_id = ? AND structure_id = ? AND COALESCE(period_label,'') = ?", s.id, f.id, p.label || '')) continue;
        const conc = concessionAmount(s.id, f.name, f.amount, p.due_date);
        run('INSERT INTO invoices(invoice_no, student_id, structure_id, description, amount, discount, concession_amount, due_date, period_label) VALUES (?,?,?,?,?,?,?,?,?)',
          nextSeq('invoice', 'INV', 5), s.id, f.id, p.caption && f.frequency !== 'once' ? `${f.name} - ${p.caption}` : (f.term ? `${f.name} (${f.term})` : f.name), f.amount, conc, conc, p.due_date, p.label);
        invoices++; createdFor.set(s.id, (createdFor.get(s.id) || 0) + 1);
      }
    }
  });
  for (const [sid, n] of createdFor) notifyFamily(sid, { title: 'New fee invoice', body: n > 1 ? `${f.name}: ${n} instalments of ${f.amount} added` : `${f.name}: ${f.amount} due on ${plan[0].due_date}`, kind: 'fee', link: '/fees' });
  audit(req, 'generate_invoices', 'fee_structure', f.id, { invoices, students: createdFor.size });
  res.json({ created: invoices, students: createdFor.size, skipped_students: students.length - createdFor.size, instalments: plan.length });
}));

// ------------------------------------------------------------ concessions (scholarship / sibling / staff ward)
r.get('/concessions', staff, ah((req, res) => {
  const where = ['1=1']; const p = [];
  if (req.query.student_id) { where.push('c.student_id = ?'); p.push(Number(req.query.student_id)); }
  if (req.query.active !== undefined) { where.push('c.active = ?'); p.push(req.query.active === '0' ? 0 : 1); }
  const bs = branchSql(req, 's.branch_id'); where.push(bs.sql); p.push(...bs.params);
  res.json({ rows: all(`SELECT c.*, s.name AS student_name, s.admission_no, cl.name || '-' || cl.section AS class_label FROM fee_concessions c
    JOIN students s ON s.id = c.student_id LEFT JOIN classes cl ON cl.id = s.class_id WHERE ${where.join(' AND ')} ORDER BY c.active DESC, c.id DESC`, ...p) });
}));
function concBody(b) {
  const kind = oneOf(b.kind, ['percent', 'flat'], 'kind');
  const value = num(b.value, 'Value', { min: 0.01, max: kind === 'percent' ? 100 : 10000000 });
  const from = date(b.valid_from ?? null, 'Valid from', { required: false }); const to = date(b.valid_to ?? null, 'Valid to', { required: false });
  if (from && to && to < from) throw bad('"Valid to" cannot be before "valid from"');
  return { kind, value, fee_head: str(b.fee_head ?? null, 'Fee head', { required: false, max: 80 }), reason: str(b.reason, 'Reason', { max: 160 }), from, to };
}
r.post('/concessions', staff, ah((req, res) => {
  const sid = int(req.body.student_id, 'student'); if (!get('SELECT 1 x FROM students WHERE id = ?', sid)) throw notFound('Student not found');
  const v = concBody(req.body);
  const out = tx(() => {
    const id = run('INSERT INTO fee_concessions(student_id, fee_head, kind, value, reason, valid_from, valid_to, created_by) VALUES (?,?,?,?,?,?,?,?)', sid, v.fee_head, v.kind, v.value, v.reason, v.from, v.to, req.user.id).lastInsertRowid;
    return { id, invoices_updated: reapplyConcessions(sid) };
  });
  audit(req, 'create_concession', 'fee_concession', out.id, { student_id: sid, ...v });
  res.status(201).json(out);
}));
r.put('/concessions/:id', staff, ah((req, res) => {
  const ex = get('SELECT * FROM fee_concessions WHERE id = ?', req.params.id); if (!ex) throw notFound();
  const v = concBody({ ...ex, valid_from: ex.valid_from, valid_to: ex.valid_to, ...req.body });
  const active = req.body.active === undefined ? ex.active : (req.body.active === 0 || req.body.active === false || req.body.active === '0' ? 0 : 1);
  const n = tx(() => { run('UPDATE fee_concessions SET fee_head=?, kind=?, value=?, reason=?, valid_from=?, valid_to=?, active=? WHERE id=?', v.fee_head, v.kind, v.value, v.reason, v.from, v.to, active, ex.id); return reapplyConcessions(ex.student_id); });
  audit(req, 'update_concession', 'fee_concession', ex.id); res.json({ ok: true, invoices_updated: n });
}));
r.delete('/concessions/:id', staff, ah((req, res) => {
  const ex = get('SELECT * FROM fee_concessions WHERE id = ?', req.params.id); if (!ex) throw notFound();
  const n = tx(() => { run('UPDATE fee_concessions SET active = 0 WHERE id = ?', ex.id); return reapplyConcessions(ex.student_id); });
  audit(req, 'remove_concession', 'fee_concession', ex.id); res.json({ ok: true, invoices_updated: n });
}));

// -------------------------------------------------------------------- invoices
r.get('/invoices', cached({ ttl: 15 }), ah((req, res) => {
  const { limit, offset } = paginate(req, { max: 500 });
  const vis = visibleStudents(req.user);
  const bs = branchSql(req, 's.branch_id');
  const where = [vis.sql, bs.sql]; const p = [...vis.params, ...bs.params];
  if (req.query.student_id) { where.push('b.student_id = ?'); p.push(Number(req.query.student_id)); }
  if (req.query.class_id) { where.push('s.class_id = ?'); p.push(Number(req.query.class_id)); }
  if (req.query.status === 'overdue') where.push("b.status IN ('unpaid','partial') AND b.due_date < date('now')");
  else if (req.query.status) { where.push('b.status = ?'); p.push(req.query.status); }
  if (req.query.q) { where.push('(s.name LIKE ? OR s.admission_no LIKE ? OR b.invoice_no LIKE ? OR s.mobile LIKE ?)'); const l = `%${req.query.q}%`; p.push(l, l, l, l); }
  const w = `WHERE ${where.join(' AND ')}`;
  const rows = all(`SELECT b.*, s.name AS student_name, s.admission_no, s.mobile, c.name || '-' || c.section AS class_label,
      (b.status IN ('unpaid','partial') AND b.due_date < date('now')) AS overdue, i.period_label, i.concession_amount
    FROM v_invoice_balance b JOIN invoices i ON i.id = b.invoice_id JOIN students s ON s.id = b.student_id LEFT JOIN classes c ON c.id = s.class_id
    ${w} ORDER BY b.due_date DESC, b.invoice_id DESC LIMIT ? OFFSET ?`, ...p, limit, offset);
  const total = get(`SELECT COUNT(*) n FROM v_invoice_balance b JOIN students s ON s.id = b.student_id ${w}`, ...p).n;
  if (req.query.format === 'csv') return sendRows(req, res, rows, 'invoices');
  res.json({ rows, total });
}));

r.post('/invoices', staff, ah((req, res) => {
  const sid = int(req.body.student_id, 'student');
  if (!get('SELECT id FROM students WHERE id = ?', sid)) throw notFound('Student not found');
  const amount = num(req.body.amount, 'Amount', { min: 0.01 });
  const discount = num(req.body.discount ?? 0, 'Discount', { min: 0, max: amount });
  const id = tx(() => run('INSERT INTO invoices(invoice_no, student_id, description, amount, discount, due_date) VALUES (?,?,?,?,?,?)',
    nextSeq('invoice', 'INV', 5), sid, str(req.body.description, 'Description', { max: 120 }), amount, discount, date(req.body.due_date, 'Due date')).lastInsertRowid);
  notifyFamily(sid, { title: 'New fee invoice', body: `${req.body.description}: ${amount - discount} due ${req.body.due_date}`, kind: 'fee', link: '/fees' });
  audit(req, 'create_invoice', 'invoice', id); res.status(201).json({ id });
}));

// scholarship / concession
r.put('/invoices/:id/discount', staff, ah((req, res) => {
  const inv = get('SELECT * FROM invoices WHERE id = ?', req.params.id); if (!inv) throw notFound();
  const d = num(req.body.discount, 'Discount', { min: 0, max: inv.amount });
  if (d + 0.005 < inv.concession_amount) throw bad(`Part of this discount (${inv.concession_amount}) comes from a concession. Edit the concession instead.`);
  const b = balanceOf(inv.id);
  if (inv.amount - d + inv.late_fee < b.paid - 0.005) throw bad('Discount would make the invoice lower than what is already paid');
  tx(() => { run('UPDATE invoices SET discount = ? WHERE id = ?', d, inv.id); recalcInvoice(inv.id); });
  audit(req, 'set_discount', 'invoice', inv.id, { discount: d, note: req.body.note }); res.json({ ok: true });
}));

// only an administrator may cancel a late fee
r.post('/invoices/:id/waive-late-fee', requireRole('admin'), ah((req, res) => {
  const inv = get('SELECT * FROM invoices WHERE id = ?', req.params.id); if (!inv) throw notFound();
  tx(() => { run('UPDATE invoices SET late_fee = 0, late_fee_waived = 1 WHERE id = ?', inv.id); recalcInvoice(inv.id); });
  notifyFamily(inv.student_id, { title: 'Late fee waived', body: `Late fee on ${inv.invoice_no} has been cancelled.`, kind: 'fee' });
  audit(req, 'waive_late_fee', 'invoice', inv.id, { was: inv.late_fee }); res.json({ ok: true });
}));

r.post('/invoices/:id/cancel', requireRole('admin'), ah((req, res) => {
  const inv = get('SELECT * FROM invoices WHERE id = ?', req.params.id); if (!inv) throw notFound();
  if (balanceOf(inv.id).paid > 0) throw conflict('Payments exist on this invoice. Refund them first.');
  run("UPDATE invoices SET status = 'cancelled' WHERE id = ?", inv.id);
  audit(req, 'cancel_invoice', 'invoice', inv.id); res.json({ ok: true });
}));

// ------------------------------------------------------------ counter payments
r.post('/pay', staff, ah((req, res) => {
  const method = oneOf(req.body.method, METHODS.filter((m) => m !== 'online'), 'method');
  const out = tx(() => recordPayment({
    invoiceId: int(req.body.invoice_id, 'invoice'), amount: num(req.body.amount, 'Amount', { min: 0.01 }), method,
    reference: str(req.body.reference, 'Reference', { required: false, max: 80 }),
    idempotencyKey: str(req.body.idempotency_key, 'key', { required: false, max: 80 }), userId: req.user.id,
    source: 'counter', note: str(req.body.note, 'Note', { required: false, max: 160 }),
    paidOn: (() => { const d = date(req.body.paid_on ?? null, 'Payment date', { required: false }); if (d && d > today()) throw bad('Payment date cannot be in the future'); return d; })(),
  }));
  if (!out.duplicate) {
    notifyFamily(out.payment.student_id, { title: 'Payment received', body: `Receipt ${out.payment.receipt_no} for ${out.payment.amount}`, kind: 'fee', link: '/fees', sms: true });
    audit(req, 'collect_payment', 'payment', out.payment.id, { amount: out.payment.amount, method });
  }
  res.status(out.duplicate ? 200 : 201).json(out);
}));

r.post('/payments/:id/refund', requireRole('admin'), ah((req, res) => {
  const p = get('SELECT * FROM payments WHERE id = ?', req.params.id); if (!p) throw notFound();
  if (p.status === 'refunded') throw conflict('Already refunded');
  if (p.deposit_id) throw conflict('This cash payment is part of a bank deposit and cannot be refunded here');
  tx(() => { run("UPDATE payments SET status = 'refunded' WHERE id = ?", p.id); recalcInvoice(p.invoice_id); });
  notifyFamily(p.student_id, { title: 'Payment refunded', body: `Receipt ${p.receipt_no} (${p.amount}) was refunded.`, kind: 'fee' });
  audit(req, 'refund_payment', 'payment', p.id, { reason: req.body.reason, amount: p.amount }); res.json({ ok: true });
}));

r.get('/payments', cached({ ttl: 15 }), ah((req, res) => {
  const { limit, offset } = paginate(req, { max: 500 });
  const vis = visibleStudents(req.user);
  const bs = branchSql(req, 's.branch_id');
  const where = [vis.sql, bs.sql]; const p = [...vis.params, ...bs.params];
  if (req.query.source) { where.push('p.source = ?'); p.push(req.query.source === 'portal' ? 'portal' : 'counter'); }
  if (req.query.student_id) { where.push('p.student_id = ?'); p.push(Number(req.query.student_id)); }
  if (req.query.method) { where.push('p.method = ?'); p.push(req.query.method); }
  if (req.query.from) { where.push('date(p.paid_at) >= ?'); p.push(req.query.from); }
  if (req.query.to) { where.push('date(p.paid_at) <= ?'); p.push(req.query.to); }
  const rows = all(`SELECT p.id, p.receipt_no, p.amount, p.method, p.reference, p.status, p.paid_at, p.deposit_id, p.source, p.note, i.invoice_no, i.description, s.name AS student_name, s.admission_no
    FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN students s ON s.id = p.student_id
    WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT ? OFFSET ?`, ...p, limit, offset);
  if (req.query.format === 'csv') return sendRows(req, res, rows, 'payments');
  res.json({ rows });
}));

r.get('/receipt/:id', ah((req, res) => {
  const p = get(`SELECT p.*, i.invoice_no, i.description, i.amount AS invoice_amount, i.discount, i.late_fee, i.due_date, u.name AS collected_by_name
     FROM payments p JOIN invoices i ON i.id = p.invoice_id LEFT JOIN users u ON u.id = p.collected_by WHERE p.id = ?`, req.params.id);
  if (!p) throw notFound('Receipt not found');
  const { student } = studentAccess(req.user, p.student_id);
  const cls = student.class_id ? get("SELECT name || '-' || section AS l FROM classes WHERE id = ?", student.class_id)?.l : null;
  const school = Object.fromEntries(all("SELECT key, value FROM settings WHERE key IN ('school_name','school_address','school_phone','currency')").map((x) => [x.key, x.value]));
  const brand = branding(branchOf(student.branch_id));
  const bal = balanceOf(p.invoice_id);
  res.json({ payment: p, student: { id: student.id, name: student.name, admission_no: student.admission_no, class_label: cls, guardian_name: student.guardian_name },
    school, brand, balance: bal, amount_in_words: amountInWords(p.amount), mode: p.source === 'portal' ? 'Online' : 'Offline (counter)',
    status_label: p.status === 'refunded' ? 'REFUNDED' : bal.balance <= 0.005 ? 'PAID IN FULL' : 'PART PAYMENT' });
}));

// ------------------------------------------------------------- consolidated dues (who owes what)
// Admin / finance see every student; a class teacher sees only the classes they are class teacher of.
function dueScope(req, alias = 's') {
  if (['admin', 'finance'].includes(req.user.role)) { const b = branchSql(req, `${alias}.branch_id`); return { sql: b.sql, params: b.params, cls: null }; }
  if (req.user.role === 'teacher') {
    const ct = teacherClasses(req.user.id).ct;
    if (!ct.length) throw forbidden('Only a class teacher can see fee dues');
    return { sql: `${alias}.class_id IN (${ct.map(() => '?').join(',')})`, params: ct, cls: ct };
  }
  throw forbidden();
}
function duesRows(req) {
  const sc = dueScope(req);
  const where = ["s.status = 'active'", sc.sql]; const p = [...sc.params];
  if (req.query.class_id) { where.push('s.class_id = ?'); p.push(Number(req.query.class_id)); }
  if (req.query.q) { const l = `%${req.query.q}%`; where.push('(s.name LIKE ? OR s.admission_no LIKE ? OR s.mobile LIKE ?)'); p.push(l, l, l); }
  const rows = all(`SELECT s.id AS student_id, s.name, s.admission_no, s.mobile, s.class_id, c.name || '-' || c.section AS class_label,
      COALESCE(SUM(CASE WHEN b.status <> 'cancelled' THEN b.total END), 0)  AS billed,
      COALESCE(SUM(CASE WHEN b.status <> 'cancelled' THEN b.paid END), 0)   AS paid,
      COALESCE(SUM(CASE WHEN b.status IN ('unpaid','partial') THEN b.balance END), 0) AS outstanding,
      COALESCE(SUM(CASE WHEN b.status IN ('unpaid','partial') AND b.due_date < date('now') THEN b.balance END), 0) AS overdue,
      COALESCE(SUM(CASE WHEN b.status IN ('unpaid','partial') AND b.due_date < date('now') THEN 1 END), 0) AS overdue_invoices,
      MIN(CASE WHEN b.status IN ('unpaid','partial') THEN b.due_date END) AS oldest_due,
      (SELECT MAX(created_at) FROM fee_reminders fr WHERE fr.student_id = s.id) AS last_reminder,
      (SELECT MAX(paid_at) FROM payments pp WHERE pp.student_id = s.id AND pp.status = 'success') AS last_payment
    FROM students s LEFT JOIN classes c ON c.id = s.class_id LEFT JOIN v_invoice_balance b ON b.student_id = s.id
    WHERE ${where.join(' AND ')} GROUP BY s.id ORDER BY overdue DESC, outstanding DESC, s.name`, ...p)
    .map((x) => ({ ...x, billed: money(x.billed), paid: money(x.paid), outstanding: money(x.outstanding), overdue: money(x.overdue) }));
  return req.query.only === 'overdue' ? rows.filter((x) => x.overdue > 0) : req.query.only === 'outstanding' ? rows.filter((x) => x.outstanding > 0) : rows;
}
r.get('/dues', cached({ ttl: 30 }), ah((req, res) => {
  const rows = duesRows(req);
  if (req.query.format === 'csv') return sendRows(req, res, rows, 'fee-dues');
  const sum = (k) => money(rows.reduce((a, b) => a + b[k], 0));
  // Totals cover every student; the list itself is capped (default 500, sorted worst-first) so a big school's screen stays fast. The CSV is complete.
  const limit = Math.min(5000, Math.max(1, parseInt(req.query.limit, 10) || 500));
  res.json({ rows: rows.slice(0, limit), total_rows: rows.length, truncated: rows.length > limit, limit,
    totals: { billed: sum('billed'), paid: sum('paid'), outstanding: sum('outstanding'), overdue: sum('overdue'), students_with_dues: rows.filter((x) => x.outstanding > 0).length, students_overdue: rows.filter((x) => x.overdue > 0).length } });
}));

// ------------------------------------------------------------- reminders to parents about late fees
const REMIND_GAP_HOURS = 6;
/** Send one reminder for one student. Returns { sent, reason?, balance, invoices, recipients }. */
function remindStudent(req, sid, { message = null, includeUpcoming = false, force = false } = {}) {
  const st = get('SELECT id, name, mobile FROM students WHERE id = ?', sid);
  if (!st) return { sent: false, reason: 'Student not found' };
  const open = all(`SELECT * FROM v_invoice_balance WHERE student_id = ? AND status IN ('unpaid','partial') ${includeUpcoming ? '' : "AND due_date < date('now')"} ORDER BY due_date`, sid);
  const balance = money(open.reduce((a, b) => a + b.balance, 0));
  if (!open.length) return { sent: false, reason: includeUpcoming ? 'Nothing is due' : 'No overdue fees', balance: 0, invoices: 0, recipients: 0 };
  if (!force && get(`SELECT 1 x FROM fee_reminders WHERE student_id = ? AND created_at > datetime('now', ?)`, sid, `-${REMIND_GAP_HOURS} hours`)) return { sent: false, reason: `Already reminded in the last ${REMIND_GAP_HOURS} hours`, balance, invoices: open.length, recipients: 0 };
  const cur = getSetting('currency', 'INR');
  const oldest = open[0].due_date;
  const body = (message && String(message).trim().slice(0, 300)) || `${st.name}: fees of ${cur} ${balance} (${open.length} invoice${open.length > 1 ? 's' : ''}) are pending since ${oldest}. Please pay at the school office or in the parent portal.`;
  const lastSms = get("SELECT COALESCE(MAX(id), 0) n FROM outbox WHERE channel = 'sms'").n;
  const recipients = notifyFamily(sid, { title: 'Fee reminder', body, kind: 'fee', link: '/fees', sms: true });
  // No parent account with a mobile number yet: still reach the family on the mobile number held on the student record.
  let extra = 0;
  if (st.mobile && !get("SELECT 1 x FROM outbox WHERE channel = 'sms' AND id > ?", lastSms)) { run("INSERT INTO outbox(channel, to_addr, subject, body) VALUES ('sms', ?, 'Fee reminder', ?)", st.mobile, `Fee reminder: ${body}`); flushSoon(); extra = 1; }
  run('INSERT INTO fee_reminders(student_id, sent_by, sent_role, balance, invoices, message, recipients) VALUES (?,?,?,?,?,?,?)', sid, req.user.id, req.user.role, balance, open.length, body, recipients + extra);
  return { sent: true, balance, invoices: open.length, recipients: recipients + extra };
}
/** Remind one student (student_id), a list (student_ids) or every student of a class with dues (class_id). */
r.post('/remind', ah((req, res) => {
  const sc = dueScope(req);   // admin/finance: everybody; class teacher: only their own class(es); everyone else 403
  let ids = [];
  if (Array.isArray(req.body.student_ids)) ids = req.body.student_ids.map(Number).filter(Number.isInteger);
  else if (req.body.student_id) ids = [int(req.body.student_id, 'student')];
  else if (req.body.class_id) ids = all("SELECT s.id FROM students s WHERE s.class_id = ? AND s.status = 'active'", int(req.body.class_id, 'class')).map((x) => x.id);
  else if (req.body.all === true && sc.cls === null) ids = duesRows({ ...req, query: { only: 'overdue' } }).map((x) => x.student_id);
  else throw bad('Choose a student or a class');
  if (!ids.length) throw bad('No students to remind');
  if (ids.length > 500) throw bad('Too many students in one go (max 500)');
  const allowed = new Set(all(`SELECT s.id FROM students s WHERE ${sc.sql} AND s.id IN (${ids.map(() => '?').join(',')})`, ...sc.params, ...ids).map((x) => x.id));
  if (sc.cls && ids.some((i) => !allowed.has(i))) throw forbidden('You can only remind parents of your own class');
  const opts = { message: req.body.message, includeUpcoming: !!req.body.include_upcoming, force: !!req.body.force };
  const results = tx(() => ids.filter((i) => allowed.has(i)).map((sid) => ({ student_id: sid, ...remindStudent(req, sid, opts) })));
  const sent = results.filter((x) => x.sent);
  if (sent.length) flushSoon();
  audit(req, 'fee_reminder', 'student', ids[0], { students: ids.length, sent: sent.length });
  res.json({ sent: sent.length, skipped: results.length - sent.length, total_balance: money(sent.reduce((a, b) => a + b.balance, 0)), results });
}));
r.get('/reminders', ah((req, res) => {
  const sc = dueScope(req);
  const where = [sc.sql]; const p = [...sc.params];
  if (req.query.student_id) { where.push('fr.student_id = ?'); p.push(Number(req.query.student_id)); }
  res.json({ rows: all(`SELECT fr.*, s.name AS student_name, s.admission_no, u.name AS sent_by_name FROM fee_reminders fr JOIN students s ON s.id = fr.student_id LEFT JOIN users u ON u.id = fr.sent_by
    WHERE ${where.join(' AND ')} ORDER BY fr.id DESC LIMIT 200`, ...p) });
}));

// ------------------------------------------------------------- transactions & status (counter payments + online orders)
r.get('/transactions', staff, cached({ ttl: 15 }), ah((req, res) => {
  const bs = branchSql(req, 's.branch_id'); const p = [...bs.params, ...bs.params];
  const where = []; const cond = (col, v) => { where.push([col, v]); };
  if (req.query.from) cond('d >= ?', req.query.from); if (req.query.to) cond('d <= ?', req.query.to);
  if (req.query.status) cond('status = ?', req.query.status); if (req.query.source) cond('source = ?', req.query.source);
  const outer = where.length ? `WHERE ${where.map((w) => w[0]).join(' AND ')}` : '';
  const rows = all(`SELECT * FROM (
      SELECT p.paid_at AS at, date(p.paid_at) AS d, p.receipt_no AS ref, p.id AS payment_id, p.amount, p.method, p.status, p.source, i.invoice_no, s.name AS student_name, s.admission_no, p.reference, p.note
        FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN students s ON s.id = p.student_id WHERE ${bs.sql}
      UNION ALL
      SELECT g.created_at, date(g.created_at), g.order_ref, NULL, g.amount, 'gateway', CASE g.status WHEN 'created' THEN 'pending' WHEN 'paid' THEN 'success' ELSE 'failed' END, 'portal', i.invoice_no, s.name, s.admission_no, NULL, NULL
        FROM gateway_orders g JOIN invoices i ON i.id = g.invoice_id JOIN students s ON s.id = g.student_id WHERE ${bs.sql} AND g.status <> 'paid'
    ) ${outer} ORDER BY at DESC LIMIT 500`, ...p, ...where.map((w) => w[1]));
  if (req.query.format === 'csv') return sendRows(req, res, rows, 'transactions');
  res.json({ rows });
}));

// ------------------------------------------------------------------- ledger (student account)
r.get('/ledger/:studentId', cached({ ttl: 15 }), ah((req, res) => {
  const { student } = studentAccess(req.user, req.params.studentId);
  const all_ = req.query.from === 'all';
  const to = date(req.query.to || today(), 'to');
  const from = all_ ? '0000-01-01' : date(req.query.from || addDays(to, -92), 'from');   // default: last 3 months
  const opening = get(`SELECT COALESCE(SUM(debit),0) - COALESCE(SUM(credit),0) AS bal FROM v_student_ledger WHERE student_id = ? AND entry_date < ?`, student.id, from).bal;
  const rows = all(`SELECT entry_date, entry_type, ref, particulars, debit, credit FROM v_student_ledger
    WHERE student_id = ? AND entry_date BETWEEN ? AND ? ORDER BY ts, ref`, student.id, from, to);
  let run_ = opening;
  const entries = rows.map((x) => { run_ = money(run_ + x.debit - x.credit); return { ...x, balance: run_ }; });
  res.json({ student: { id: student.id, name: student.name, admission_no: student.admission_no }, from: all_ ? null : from, to, opening_balance: money(opening),
    total_debit: money(rows.reduce((a, b) => a + b.debit, 0)), total_credit: money(rows.reduce((a, b) => a + b.credit, 0)), closing_balance: money(run_), entries });
}));

// ------------------------------------------------------------- online payment portal (parents)
r.post('/portal/order', requireRole('parent'), ah(async (req, res) => {
  const inv = get('SELECT * FROM invoices WHERE id = ?', int(req.body.invoice_id, 'invoice')); if (!inv) throw notFound('Invoice not found');
  studentAccess(req.user, inv.student_id);
  const bal = balanceOf(inv.id);
  if (inv.status === 'cancelled' || bal.balance <= 0.005) throw bad('Nothing is due on this invoice');
  const amount = req.body.amount ? num(req.body.amount, 'Amount', { min: 1 }) : bal.balance;
  if (amount > money(bal.balance) + 0.005) throw bad('Amount exceeds the outstanding balance');
  const g = gateway();
  const created = await g.createOrder({ orderRef: newOrderRef(), amount: money(amount), invoiceNo: inv.invoice_no });
  const ref = created.orderRef;
  run('INSERT INTO gateway_orders(order_ref, invoice_id, student_id, amount, created_by) VALUES (?,?,?,?,?)', ref, inv.id, inv.student_id, money(amount), req.user.id);
  res.status(201).json({ order_ref: ref, amount: money(amount), invoice_no: inv.invoice_no, ...created, provider_name: g.name });
}));

r.post('/portal/confirm', requireRole('parent'), ah(async (req, res) => {
  const ref = str(req.body.order_ref, 'order_ref', { max: 60 });
  const o0 = get('SELECT * FROM gateway_orders WHERE order_ref = ?', ref);
  if (!o0) throw notFound('Order not found');
  studentAccess(req.user, o0.student_id);
  // verify with the gateway first (network call, so outside the DB transaction)
  const v = o0.status === 'paid' ? null : await gateway().verify({ ...req.body, orderRef: ref });
  const method = oneOf(v?.method ?? req.body.method ?? 'upi', ['upi', 'card', 'netbanking'], 'method');
  const result = tx(() => {
    const o = get('SELECT * FROM gateway_orders WHERE order_ref = ?', ref);
    if (o.status === 'paid') return { duplicate: true, payment: get('SELECT * FROM payments WHERE idempotency_key = ?', `order:${ref}`) };
    if (!v?.ok) { run("UPDATE gateway_orders SET status = 'failed' WHERE id = ?", o.id); return { failed: true }; }
    const out = recordPayment({ invoiceId: o.invoice_id, amount: o.amount, method, reference: v.reference, idempotencyKey: `order:${ref}`, userId: req.user.id, source: 'portal' });
    run("UPDATE gateway_orders SET status = 'paid' WHERE id = ?", o.id);
    return out;
  });
  if (result.failed) return res.status(402).json({ error: 'Payment could not be verified or was declined. No money was taken. You can try again.' });
  if (!result.duplicate) {
    notifyFamily(result.payment.student_id, { title: 'Payment received', body: `Receipt ${result.payment.receipt_no} for ${result.payment.amount}`, kind: 'fee', link: '/fees', sms: true });
    notifyAdmins({ title: 'Online payment received', body: `${result.payment.receipt_no} - ${result.payment.amount}`, kind: 'fee', link: '/finance' });
    audit(req, 'online_payment', 'payment', result.payment.id, { amount: result.payment.amount });
  }
  res.json({ ok: true, payment: result.payment, duplicate: !!result.duplicate });
}));

export default r;
