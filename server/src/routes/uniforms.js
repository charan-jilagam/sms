import { Router } from 'express';
import { get, all, run, tx, nextSeq } from '../db/index.js';
import { ah, bad, notFound, forbidden, conflict, str, num, int, date, oneOf, today, addDays, money } from '../utils/http.js';
import { cached } from '../utils/cache.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import { notifyFamily } from '../utils/notify.js';
import { visibleStudents } from '../utils/access.js';
import { balanceOf, recalcInvoice, recordPayment } from '../utils/billing.js';
import { branchSql } from '../utils/branch.js';
import { sendRows } from '../utils/csv.js';

/** Uniform stock, distribution to students and collection of the money (through an ordinary fee invoice, so dues and receipts just work). */
const r = Router();
r.use(authenticate);
const staff = requireRole('admin', 'finance');

r.get('/items', ah((req, res) => {
  if (!['admin', 'finance', 'teacher'].includes(req.user.role)) throw forbidden();
  res.json({ rows: all(`SELECT i.*, COALESCE((SELECT SUM(qty) FROM uniform_issues u WHERE u.item_id = i.id AND u.status = 'issued'), 0) AS issued FROM uniform_items i ${req.query.all ? '' : 'WHERE i.active = 1'} ORDER BY i.name, i.size`) });
}));
const itemBody = (b, ex = {}) => { const m = { ...ex, ...b }; return { name: str(m.name, 'Item', { max: 60 }), size: str(m.size || 'Free', 'Size', { max: 20 }), price: num(m.price ?? 0, 'Price', { min: 0 }), stock: int(m.stock ?? 0, 'Stock', { min: 0, max: 100000 }) }; };
r.post('/items', staff, ah((req, res) => {
  const v = itemBody(req.body);
  if (get('SELECT 1 x FROM uniform_items WHERE name = ? AND size = ?', v.name, v.size)) throw conflict('This item and size already exist');
  const id = run('INSERT INTO uniform_items(name, size, price, stock) VALUES (?,?,?,?)', v.name, v.size, v.price, v.stock).lastInsertRowid;
  audit(req, 'create_uniform_item', 'uniform_item', id); res.status(201).json({ id });
}));
r.put('/items/:id', staff, ah((req, res) => {
  const ex = get('SELECT * FROM uniform_items WHERE id = ?', req.params.id); if (!ex) throw notFound(); const v = itemBody(req.body, ex);
  if (get('SELECT 1 x FROM uniform_items WHERE name = ? AND size = ? AND id <> ?', v.name, v.size, ex.id)) throw conflict('This item and size already exist');
  run('UPDATE uniform_items SET name=?, size=?, price=?, stock=?, active=? WHERE id=?', v.name, v.size, v.price, v.stock, req.body.active === undefined ? ex.active : (req.body.active ? 1 : 0), ex.id); res.json({ ok: true });
}));
// add (or correct) stock: delta may be negative but never below zero
r.post('/items/:id/stock', staff, ah((req, res) => {
  const ex = get('SELECT * FROM uniform_items WHERE id = ?', req.params.id); if (!ex) throw notFound();
  const d = int(req.body.delta, 'Change', { min: -100000, max: 100000 }); if (ex.stock + d < 0) throw bad(`Only ${ex.stock} in stock`);
  run('UPDATE uniform_items SET stock = stock + ? WHERE id = ?', d, ex.id); audit(req, 'uniform_stock', 'uniform_item', ex.id, { delta: d }); res.json({ ok: true, stock: ex.stock + d });
}));

/** Issue one or more items to a student. collect: 'invoice' (parent pays later), 'paid_now' (cash at the counter), 'free'. */
r.post('/issue', staff, ah((req, res) => {
  const st = get('SELECT * FROM students WHERE id = ?', int(req.body.student_id, 'student')); if (!st) throw notFound('Student not found');
  const lines = Array.isArray(req.body.items) ? req.body.items : []; if (!lines.length) throw bad('Choose at least one item');
  const collect = oneOf(req.body.collect || 'invoice', ['invoice', 'paid_now', 'free'], 'collect');
  const method = collect === 'paid_now' ? oneOf(req.body.method || 'cash', ['cash', 'upi', 'card', 'netbanking', 'cheque'], 'method') : null;
  const out = tx(() => {
    const issued = []; let total = 0;
    for (const l of lines) {
      const qty = int(l.qty ?? 1, 'Quantity', { min: 1, max: 50 }); const item = get('SELECT * FROM uniform_items WHERE id = ? AND active = 1', int(l.item_id, 'item'));
      if (!item) throw notFound('Item not found');
      if (item.stock < qty) throw conflict(`Only ${item.stock} of ${item.name} (${item.size}) in stock`);
      run('UPDATE uniform_items SET stock = stock - ? WHERE id = ?', qty, item.id);
      const price = collect === 'free' ? 0 : item.price; const amount = money(price * qty); total += amount;
      issued.push({ id: run('INSERT INTO uniform_issues(student_id, item_id, qty, unit_price, amount, issued_by, note) VALUES (?,?,?,?,?,?,?)', st.id, item.id, qty, price, amount, req.user.id, str(req.body.note ?? null, 'Note', { required: false, max: 160 })).lastInsertRowid, item, qty });
    }
    let invoice = null, receipt = null;
    if (total > 0) {
      const desc = `Uniform: ${issued.map((x) => `${x.item.name} ${x.item.size} x${x.qty}`).join(', ')}`.slice(0, 120);
      const invId = run('INSERT INTO invoices(invoice_no, student_id, description, amount, due_date) VALUES (?,?,?,?,?)', nextSeq('invoice', 'INV', 5), st.id, desc, money(total), date(req.body.due_date || addDays(today(), 7), 'Due date')).lastInsertRowid;
      for (const x of issued) run('UPDATE uniform_issues SET invoice_id = ? WHERE id = ?', invId, x.id);
      invoice = invId;
      if (collect === 'paid_now') receipt = recordPayment({ invoiceId: invId, amount: total, method, userId: req.user.id, source: 'counter', note: 'Uniform' }).payment;
    }
    return { issues: issued.map((x) => x.id), total: money(total), invoice_id: invoice, receipt_id: receipt?.id ?? null, receipt_no: receipt?.receipt_no ?? null };
  });
  if (out.invoice_id && collect === 'invoice') notifyFamily(st.id, { title: 'Uniform issued', body: `${money(out.total)} added to fees for ${st.name}.`, kind: 'fee', link: '/fees', sms: true });
  audit(req, 'issue_uniform', 'student', st.id, out); res.status(201).json(out);
}));
r.post('/issues/:id/return', staff, ah((req, res) => {
  const u = get('SELECT * FROM uniform_issues WHERE id = ?', req.params.id); if (!u) throw notFound();
  if (u.status === 'returned') throw conflict('Already returned');
  tx(() => {
    if (u.invoice_id) {
      const inv = get('SELECT * FROM invoices WHERE id = ?', u.invoice_id); const b = balanceOf(u.invoice_id);
      if (b.paid > 0) throw conflict('This uniform has been paid for. Refund the payment first, then return it.');
      const left = money(inv.amount - u.amount);
      if (left <= 0.005) run("UPDATE invoices SET status = 'cancelled' WHERE id = ?", inv.id); else { run('UPDATE invoices SET amount = ?, discount = MIN(discount, ?) WHERE id = ?', left, left, inv.id); recalcInvoice(inv.id); }
    }
    run("UPDATE uniform_issues SET status = 'returned' WHERE id = ?", u.id); run('UPDATE uniform_items SET stock = stock + ? WHERE id = ?', u.qty, u.item_id);
  });
  audit(req, 'return_uniform', 'student', u.student_id, { issue: u.id }); res.json({ ok: true });
}));

// who has what, and has it been paid for
r.get('/issues', ah((req, res) => {
  const vis = visibleStudents(req.user); const bs = branchSql(req, 's.branch_id');
  const where = [vis.sql, bs.sql]; const p = [...vis.params, ...bs.params];
  if (req.query.student_id) { where.push('u.student_id = ?'); p.push(Number(req.query.student_id)); }
  if (req.query.class_id) { where.push('s.class_id = ?'); p.push(Number(req.query.class_id)); }
  if (req.query.status) { where.push('u.status = ?'); p.push(req.query.status); }
  const rows = all(`SELECT u.*, i.name AS item_name, i.size, s.name AS student_name, s.admission_no, c.name || '-' || c.section AS class_label, inv.invoice_no,
      CASE WHEN u.invoice_id IS NULL THEN 'free' ELSE COALESCE((SELECT b.status FROM v_invoice_balance b WHERE b.invoice_id = u.invoice_id), 'unpaid') END AS payment_status
    FROM uniform_issues u JOIN uniform_items i ON i.id = u.item_id JOIN students s ON s.id = u.student_id LEFT JOIN classes c ON c.id = s.class_id LEFT JOIN invoices inv ON inv.id = u.invoice_id
    WHERE ${where.join(' AND ')} ORDER BY u.id DESC LIMIT 500`, ...p);
  if (req.query.format === 'csv') return sendRows(req, res, rows.map(({ id, student_id, item_id, invoice_id, issued_by, ...x }) => x), 'uniform-issues');
  res.json({ rows });
}));
// per class: who still has no uniform, who has not paid
r.get('/tracking', requireRole('admin', 'finance', 'teacher'), cached({ ttl: 20 }), ah((req, res) => {
  const vis = visibleStudents(req.user); const bs = branchSql(req, 's.branch_id');
  const where = ["s.status = 'active'", vis.sql, bs.sql]; const p = [...vis.params, ...bs.params];
  if (req.query.class_id) { where.push('s.class_id = ?'); p.push(Number(req.query.class_id)); }
  // One pass per table instead of a sub-query per student (the old form took ~50 s for 6,000 students, this takes ~20 ms).
  // "pending" counts each invoice once, even when several issues were billed on the same invoice.
  const rows = all(`SELECT s.id AS student_id, s.name, s.admission_no, c.name || '-' || c.section AS class_label,
      COALESCE(ui.pieces, 0) AS pieces, COALESCE(ui.billed, 0) AS billed, COALESCE(pd.pending, 0) AS pending
    FROM students s LEFT JOIN classes c ON c.id = s.class_id
    LEFT JOIN (SELECT student_id, SUM(qty) AS pieces, SUM(amount) AS billed FROM uniform_issues WHERE status = 'issued' GROUP BY student_id) ui ON ui.student_id = s.id
    LEFT JOIN (SELECT x.student_id, SUM(i.amount - i.discount + i.late_fee - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = i.id AND p.status = 'success'), 0)) AS pending
               FROM (SELECT DISTINCT student_id, invoice_id FROM uniform_issues WHERE status = 'issued' AND invoice_id IS NOT NULL) x
               JOIN invoices i ON i.id = x.invoice_id WHERE i.status IN ('unpaid','partial') GROUP BY x.student_id) pd ON pd.student_id = s.id
    WHERE ${where.join(' AND ')} ORDER BY c.name, c.section, s.name`, ...p)
    .map((x) => ({ ...x, billed: money(x.billed), pending: money(x.pending), state: x.pieces === 0 ? 'not_issued' : x.pending > 0 ? 'payment_pending' : 'collected' }));
  if (req.query.format === 'csv') return sendRows(req, res, rows, 'uniform-tracking');
  res.json({ rows, totals: { not_issued: rows.filter((x) => x.state === 'not_issued').length, payment_pending: rows.filter((x) => x.state === 'payment_pending').length, collected: rows.filter((x) => x.state === 'collected').length } });
}));

export default r;
