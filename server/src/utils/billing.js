import { get, all, run, nextSeq } from '../db/index.js';
import { bad, notFound, money } from './http.js';

export function balanceOf(invoiceId) {
  return get('SELECT * FROM v_invoice_balance WHERE invoice_id = ?', invoiceId);
}

export function recalcInvoice(invoiceId) {
  const b = balanceOf(invoiceId);
  if (!b) return null;
  const inv = get('SELECT status FROM invoices WHERE id = ?', invoiceId);
  if (inv.status === 'cancelled') return 'cancelled';
  const status = b.balance <= 0.005 ? 'paid' : b.paid > 0 ? 'partial' : 'unpaid';
  run('UPDATE invoices SET status = ? WHERE id = ?', status, invoiceId);
  return status;
}

/**
 * Record a payment. MUST be called inside tx(). Idempotent per idempotencyKey, so a double click,
 * a network retry or a repeated gateway callback can never charge a student twice.
 */
export function recordPayment({ invoiceId, amount, method, reference = null, idempotencyKey = null, userId = null, source = 'counter', note = null, paidOn = null }) {
  if (idempotencyKey) {
    const ex = get('SELECT * FROM payments WHERE idempotency_key = ?', idempotencyKey);
    if (ex) return { payment: ex, duplicate: true };
  }
  const inv = get('SELECT * FROM invoices WHERE id = ?', invoiceId);
  if (!inv) throw notFound('Invoice not found');
  if (inv.status === 'cancelled') throw bad('This invoice was cancelled');
  const amt = money(amount);
  if (!(amt > 0)) throw bad('Enter an amount greater than zero');
  const bal = balanceOf(invoiceId);
  if (bal.balance <= 0.005) throw bad('This invoice is already fully paid');
  if (amt > money(bal.balance) + 0.005) throw bad(`Amount exceeds the outstanding balance (${money(bal.balance)})`);
  const receipt = nextSeq('receipt', 'RCT', 4);
  const info = run(
    `INSERT INTO payments(receipt_no, invoice_id, student_id, amount, method, reference, idempotency_key, collected_by, source, note, paid_at)
     VALUES (?,?,?,?,?,?,?,?,?,?, COALESCE(?, datetime('now')))`,
    receipt, invoiceId, inv.student_id, amt, method, reference, idempotencyKey, userId, source, note, paidOn ? `${paidOn} ${new Date().toISOString().slice(11, 19)}` : null,
  );
  recalcInvoice(invoiceId);
  return { payment: get('SELECT * FROM payments WHERE id = ?', info.lastInsertRowid), duplicate: false };
}

// ------------------------------------------------------------------ fee plans (monthly / term-wise) and concessions
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** YYYY-MM-DD plus n calendar months, clamped to the end of a short month (31 Jan + 1 month = 28/29 Feb). */
export function addMonthsISO(d, n) {
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}
/** The instalments of a fee head: once -> 1; monthly -> one per month; termly -> one every 3 months (Term 1, Term 2 ...). */
export function instalments(f) {
  if (f.frequency === 'monthly') {
    return Array.from({ length: f.periods }, (_, k) => { const due = addMonthsISO(f.due_date, k); return { label: due.slice(0, 7), caption: `${MONTHS[Number(due.slice(5, 7)) - 1]} ${due.slice(0, 4)}`, due_date: due }; });
  }
  if (f.frequency === 'termly') {
    return Array.from({ length: f.periods }, (_, k) => ({ label: `Term ${k + 1}`, caption: `Term ${k + 1}`, due_date: addMonthsISO(f.due_date, 3 * k) }));
  }
  return [{ label: null, caption: f.term || null, due_date: f.due_date }];
}

/** Concession (scholarship / sibling / staff-ward discount) for one fee head of one student on one due date. */
export function concessionAmount(studentId, feeHead, amount, dueDate) {
  let total = 0;
  for (const c of all(`SELECT * FROM fee_concessions WHERE student_id = ? AND active = 1
      AND (fee_head IS NULL OR fee_head = ? COLLATE NOCASE) AND (valid_from IS NULL OR valid_from <= ?) AND (valid_to IS NULL OR valid_to >= ?)`, studentId, feeHead, dueDate, dueDate)) {
    total += c.kind === 'percent' ? (amount * c.value) / 100 : c.value;
  }
  return money(Math.min(total, amount));
}

/**
 * Re-apply a student's concessions to their open fee-plan invoices. The concession part of the discount is tracked separately from
 * any manual discount, so changing / removing a concession never touches a discount somebody typed in. Never lowers an invoice below what is already paid.
 */
export function reapplyConcessions(studentId) {
  let touched = 0;
  for (const i of all(`SELECT i.*, f.name AS head FROM invoices i JOIN fee_structures f ON f.id = i.structure_id
      WHERE i.student_id = ? AND i.status IN ('unpaid','partial')`, studentId)) {
    const manual = Math.max(0, money(i.discount - i.concession_amount));
    let c = concessionAmount(studentId, i.head, i.amount - manual, i.due_date);
    const paid = balanceOf(i.id).paid;
    while (c > 0 && i.amount - (manual + c) + i.late_fee < paid - 0.005) c = Math.max(0, money(c - 1));
    if (c === i.concession_amount) continue;
    run('UPDATE invoices SET discount = ?, concession_amount = ? WHERE id = ?', money(manual + c), c, i.id);
    recalcInvoice(i.id); touched++;
  }
  return touched;
}
