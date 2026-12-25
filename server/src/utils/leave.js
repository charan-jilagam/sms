import { get, all, run, tx, getSetting } from '../db/index.js';
import { bad } from './http.js';
import { addDays } from './http.js';
import { shiftOf, isWorkDay } from './attendance.js';

export const LEAVE_TYPES = ['casual', 'sick', 'earned', 'unpaid'];

/** Leave year containing `d` (starts on the 1st of Settings > leave_year_start_month, April by default). */
export function leaveYear(d) {
  const sm = Math.min(12, Math.max(1, Number(getSetting('leave_year_start_month')) || 4));
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
  const sy = m >= sm ? y : y - 1;
  const start = `${sy}-${String(sm).padStart(2, '0')}-01`;
  return { start, end: addDays(`${sy + 1}-${String(sm).padStart(2, '0')}-01`, -1), label: sm === 1 ? `${sy}` : `${sy}-${String((sy + 1) % 100).padStart(2, '0')}` };
}

/** Paid days already taken (approved, not LOP) of one type in one leave year. */
function usedPaid(empId, type, ly, exceptLeaveId = 0) {
  return get(`SELECT COALESCE(SUM(d.days - d.lop_days), 0) n FROM staff_leave_days d JOIN staff_leaves l ON l.id = d.leave_id
    WHERE d.employee_id = ? AND d.leave_type = ? AND d.leave_date BETWEEN ? AND ? AND l.status = 'approved' AND l.id <> ?`, empId, type, ly.start, ly.end, exceptLeaveId).n;
}

export function balances(empId, on) {
  const ly = leaveYear(on);
  return {
    leave_year: ly.label, from: ly.start, to: ly.end,
    types: all('SELECT * FROM leave_types ORDER BY CASE code WHEN \'casual\' THEN 0 WHEN \'sick\' THEN 1 WHEN \'earned\' THEN 2 ELSE 3 END').map((t) => {
      const used = usedPaid(empId, t.code, ly);
      const taken = get(`SELECT COALESCE(SUM(d.days),0) n, COALESCE(SUM(d.lop_days),0) lop FROM staff_leave_days d JOIN staff_leaves l ON l.id = d.leave_id
        WHERE d.employee_id = ? AND d.leave_type = ? AND d.leave_date BETWEEN ? AND ? AND l.status = 'approved'`, empId, t.code, ly.start, ly.end);
      return { code: t.code, name: t.name, paid: !!t.paid, allow_half_day: !!t.allow_half_day, quota: t.paid ? t.annual_quota : 0, used_paid: used, remaining: t.paid ? Math.max(0, t.annual_quota - used) : 0, taken_days: taken.n, lop_days: taken.lop };
    }),
  };
}

/** The leave days of a request: working days only (the shift's weekly pattern minus holidays), 0.5 for a half day. */
export function leaveDays(emp, { from, to, day_part = 'full', leave_type }) {
  if (!LEAVE_TYPES.includes(leave_type)) throw bad('Unknown leave type');
  if (!['full', 'first_half', 'second_half'].includes(day_part)) throw bad('Day part must be full, first_half or second_half');
  if (to < from) throw bad('To date must be on or after From date');
  if (day_part !== 'full' && from !== to) throw bad('A half-day leave is for a single date');
  if (day_part !== 'full' && !get('SELECT allow_half_day FROM leave_types WHERE code = ?', leave_type)?.allow_half_day) throw bad('Half days are not allowed for this leave type');
  const shift = shiftOf(emp); const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { if (out.length > 370) throw bad('Leave range is too long'); if (isWorkDay(shift, d)) out.push({ date: d, days: day_part === 'full' ? 1 : 0.5 }); }
  if (!out.length) throw bad('There are no working days in this range (holiday or weekly off)');
  return out;
}

/** Split the days of a leave into paid (within the yearly quota) and Loss of Pay. */
export function allocate(empId, leaveType, days, exceptLeaveId = 0) {
  const t = get('SELECT * FROM leave_types WHERE code = ?', leaveType);
  const left = new Map();
  return days.map((x) => {
    if (!t.paid) return { ...x, lop: x.days };
    const ly = leaveYear(x.date);
    if (!left.has(ly.start)) left.set(ly.start, Math.max(0, t.annual_quota - usedPaid(empId, leaveType, ly, exceptLeaveId)));
    const rem = left.get(ly.start); const paid = Math.min(rem, x.days); left.set(ly.start, rem - paid);
    return { ...x, lop: Math.round((x.days - paid) * 100) / 100 };
  });
}

/** Approve: write per-day rows (paid / LOP split) and mark the attendance. MUST run inside tx(). */
export function applyApproval(leave, decidedBy) {
  const emp = get('SELECT * FROM employees WHERE id = ?', leave.employee_id);
  const alloc = allocate(leave.employee_id, leave.leave_type, leaveDays(emp, { from: leave.from_date, to: leave.to_date, day_part: leave.day_part, leave_type: leave.leave_type }), leave.id);
  run('DELETE FROM staff_leave_days WHERE leave_id = ?', leave.id);
  for (const x of alloc) {
    run('INSERT INTO staff_leave_days(leave_id, employee_id, leave_date, leave_type, days, lop_days) VALUES (?,?,?,?,?,?)', leave.id, leave.employee_id, x.date, leave.leave_type, x.days, x.lop);
    if (x.days >= 1) run(`INSERT INTO staff_attendance(employee_id, date, status, marked_by, source) VALUES (?,?,'L',?,'leave')
        ON CONFLICT(employee_id, date) DO UPDATE SET status = 'L', source = 'leave', marked_by = excluded.marked_by WHERE staff_attendance.status = 'A'`, leave.employee_id, x.date, decidedBy);
  }
  const days = alloc.reduce((a, b) => a + b.days, 0), lop = alloc.reduce((a, b) => a + b.lop, 0);
  run('UPDATE staff_leaves SET days = ?, lop_days = ? WHERE id = ?', days, Math.round(lop * 100) / 100, leave.id);
  return { days, lop_days: Math.round(lop * 100) / 100 };
}
