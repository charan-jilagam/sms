import { get, all, run, tx, getSetting } from '../db/index.js';
import { bad, conflict, notFound, addDays } from './http.js';
import { notify, notifyAdmins } from './notify.js';
import { localParts, hhmmToMinutes, minutesToHhmm, dowOf, toLocalStamp } from './tz.js';

/**
 * Staff attendance from biometric punches.
 *  - punches are stored in school-local time ("YYYY-MM-DD HH:MM:SS");
 *  - the first IN of the day decides "late" (more than the shift's grace minutes after its start);
 *  - worked time = sum of IN->OUT pairs; the day is P / H / A by the shift's minimum minutes;
 *  - rows entered by hand ('manual') or created by an approved leave ('leave') are never overwritten.
 */
export const defaultShift = () => get('SELECT * FROM staff_shifts WHERE is_default = 1') || get('SELECT * FROM staff_shifts ORDER BY id LIMIT 1');
export const shiftOf = (emp) => (emp.shift_id && get('SELECT * FROM staff_shifts WHERE id = ?', emp.shift_id)) || defaultShift();
export const isHoliday = (d) => !!get("SELECT 1 x FROM announcements WHERE kind = 'holiday' AND start_date <= ? AND COALESCE(end_date, start_date) >= ?", d, d);
export const isWorkDay = (shift, d) => shift.work_days.split(',').map(Number).includes(dowOf(d)) && !isHoliday(d);
export const leaveDay = (empId, d) => get('SELECT * FROM staff_leave_days WHERE employee_id = ? AND leave_date = ?', empId, d);

/** Working days of a month for a shift (its weekly pattern minus holidays). Used by payroll. */
export function workingDaysOf(month, shift = defaultShift()) {
  const [y, m] = month.split('-').map(Number); const n = new Date(Date.UTC(y, m, 0)).getUTCDate(); let c = 0;
  for (let d = 1; d <= n; d++) if (isWorkDay(shift, `${month}-${String(d).padStart(2, '0')}`)) c++;
  return c;
}

function haversineM(a, b, c, d) {
  const R = 6371000, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(c - a), dLng = rad(d - b);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export function campus() {
  const lat = Number(getSetting('campus_lat')), lng = Number(getSetting('campus_lng'));
  if (!getSetting('campus_lat') || !getSetting('campus_lng') || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng, radius_m: Number(getSetting('campus_radius_m')) || 300 };
}
export function outsideCampus(lat, lng) {
  const c = campus(); if (!c || lat == null || lng == null) return 0;
  return haversineM(c.lat, c.lng, lat, lng) > c.radius_m ? 1 : 0;
}

const secOf = (t) => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + (s || 0); };

/** What the punches of one day add up to (read-only). `finalize` closes an open session at shift end. */
export function computeDay(emp, d, { finalize = false } = {}) {
  const empId = emp.id;
  const shift = shiftOf(emp);
  const punches = all('SELECT * FROM staff_punches WHERE employee_id = ? AND local_date = ? ORDER BY punched_at, id', empId, d);
  const now = localParts();
  const live = d === now.date && !finalize;
  let worked = 0, open = null, missed = 0;
  for (const p of punches) {
    const t = secOf(p.punched_at.slice(11));
    if (p.kind === 'in') { if (open === null) open = t; }
    else if (open !== null) { worked += Math.max(0, t - open); open = null; }
  }
  if (open !== null) {
    if (live) worked += Math.max(0, secOf(now.time) - open);
    else { missed = 1; const end = hhmmToMinutes(shift.end_time) * 60; worked += Math.max(0, end - open); }
  }
  const mins = Math.floor(worked / 60);
  const firstIn = punches.find((p) => p.kind === 'in')?.punched_at.slice(11) || null;
  const lastOutP = [...punches].reverse().find((p) => p.kind === 'out');
  const lastOut = lastOutP ? lastOutP.punched_at.slice(11) : null;
  const late = firstIn ? Math.max(0, Math.floor(secOf(firstIn) / 60) - hhmmToMinutes(shift.start_time)) : 0;
  let status = mins >= shift.min_full_minutes ? 'P' : mins >= shift.min_half_minutes ? 'H' : 'A';
  if (live && open !== null && status === 'A') status = 'P';   // still at work: shown present until the day closes
  return { employee_id: empId, date: d, status, first_in: firstIn, last_out: lastOut, worked_minutes: mins, late_minutes: late, missed_out: !!missed, open: open !== null, shift };
}

/** Recompute one employee-day from its punches and store it. */
export function rollupDay(empId, d, opts = {}) {
  const emp = get('SELECT * FROM employees WHERE id = ?', empId); if (!emp) return null;
  const { status, first_in: firstIn, last_out: lastOut, worked_minutes: mins, late_minutes: late, missed_out, open } = computeDay(emp, d, opts); const missed = missed_out ? 1 : 0;
  run(`INSERT INTO staff_attendance(employee_id, date, status, marked_by, first_in, last_out, worked_minutes, late_minutes, missed_out, source)
       VALUES (?,?,?,NULL,?,?,?,?,?,'biometric')
       ON CONFLICT(employee_id, date) DO UPDATE SET
         status = CASE WHEN staff_attendance.source IN ('manual','leave') THEN staff_attendance.status ELSE excluded.status END,
         source = CASE WHEN staff_attendance.source IN ('manual','leave') THEN staff_attendance.source ELSE 'biometric' END,
         first_in = excluded.first_in, last_out = excluded.last_out, worked_minutes = excluded.worked_minutes, late_minutes = excluded.late_minutes, missed_out = excluded.missed_out`,
    empId, d, status, firstIn, lastOut, mins, late, missed);
  return { employee_id: empId, date: d, status, first_in: firstIn, last_out: lastOut, worked_minutes: mins, late_minutes: late, missed_out: !!missed, open };
}

/**
 * Record one punch (face kiosk, self punch, push device or manual correction).
 * Direction is automatic (IN, OUT, IN, OUT ...) unless given. A repeat within `debounceSec` is ignored, so a face standing in front
 * of the camera cannot flip IN/OUT by accident.
 */
export function recordPunch({ employeeId, at = null, direction = null, source = 'face', confidence = null, lat = null, lng = null, note = null, createdBy = null, debounceSec = 60 }) {
  const emp = get('SELECT * FROM employees WHERE id = ?', employeeId);
  if (!emp) throw notFound('Staff member not found');
  if (emp.status !== 'active') throw conflict('This staff member is inactive');
  const stamp = toLocalStamp(at); if (!stamp) throw bad('Punch time is not valid');
  const now = localParts();
  if (stamp > addMinutesStamp(now.stamp, 5)) throw bad('Punch time is in the future. Check the device clock.');
  if (source !== 'manual' && stamp < addMinutesStamp(now.stamp, -60 * 24 * 2)) throw bad('Punch is too old to accept (more than 2 days)');
  const d = stamp.slice(0, 10);
  const out = tx(() => {
    const last = get('SELECT * FROM staff_punches WHERE employee_id = ? AND local_date = ? AND punched_at <= ? ORDER BY punched_at DESC, id DESC LIMIT 1', employeeId, d, stamp);
    if (last && !direction && (secOf(stamp.slice(11)) - secOf(last.punched_at.slice(11))) < debounceSec && source !== 'manual')
      return { ignored: true, punch: last };
    const kind = direction || (!last || last.kind === 'out' ? 'in' : 'out');
    const first = !get('SELECT 1 x FROM staff_punches WHERE employee_id = ? AND local_date = ?', employeeId, d);
    const outside = outsideCampus(lat, lng);
    let id;
    try { id = run('INSERT INTO staff_punches(employee_id, punched_at, local_date, kind, source, confidence, lat, lng, outside_campus, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      employeeId, stamp, d, kind, source, confidence, lat, lng, outside, note, createdBy).lastInsertRowid; }
    catch (e) { if (/UNIQUE/.test(e.message)) return { ignored: true, punch: get('SELECT * FROM staff_punches WHERE employee_id = ? AND punched_at = ?', employeeId, stamp) }; throw e; }
    const day = rollupDay(employeeId, d);
    const alert = first && kind === 'in' && source !== 'manual' && d === now.date ? maybeLateAlert(emp, day) : null;
    return { punch: get('SELECT * FROM staff_punches WHERE id = ?', id), day, late_alert: alert };
  });
  return { employee: { id: emp.id, name: emp.name, emp_code: emp.emp_code }, ...out };
}
function addMinutesStamp(stamp, m) {
  const t = new Date(`${stamp.replace(' ', 'T')}Z`); t.setUTCMinutes(t.getUTCMinutes() + m);
  return t.toISOString().slice(0, 19).replace('T', ' ');
}

/** More than `grace` minutes after the shift start on a working day (and not on leave): one alert per person per day. */
function maybeLateAlert(emp, day) {
  const shift = shiftOf(emp);
  if (day.late_minutes <= shift.grace_minutes || !isWorkDay(shift, day.date) || leaveDay(emp.id, day.date)) return null;
  const message = `${emp.name} checked in at ${day.first_in.slice(0, 5)} - ${day.late_minutes} min late (shift starts ${shift.start_time}).`;
  const info = run('INSERT OR IGNORE INTO staff_alerts(employee_id, kind, alert_date, minutes, message) VALUES (?,?,?,?,?)', emp.id, 'late', day.date, day.late_minutes, message);
  if (!info.changes) return null;
  notifyAdmins({ title: 'Late arrival', body: message, kind: 'hr', link: '/staff-attendance' });
  if (emp.user_id) notify(emp.user_id, { title: 'You were marked late today', body: `You checked in ${day.late_minutes} min after ${shift.start_time}.`, kind: 'hr', link: '/my-work' });
  return { id: info.lastInsertRowid, minutes: day.late_minutes, message };
}

/**
 * Close a day: employees with no punches on a working day become Absent (or Leave), open sessions are closed at shift end.
 * Skipped for days with no punches from anybody (holiday, device down), so a school that has not started using the
 * biometric system is never marked absent by mistake.
 */
export function finalizeDay(d) {
  if (!get('SELECT 1 x FROM staff_punches WHERE local_date = ?', d)) return { date: d, skipped: true, updated: 0 };
  let updated = 0;
  tx(() => {
    for (const e of all("SELECT * FROM employees WHERE status = 'active' AND (join_date IS NULL OR join_date <= ?)", d)) {
      const shift = shiftOf(e);
      if (!isWorkDay(shift, d)) continue;
      const lv = leaveDay(e.id, d);
      const has = get('SELECT 1 x FROM staff_punches WHERE employee_id = ? AND local_date = ?', e.id, d);
      if (has) { rollupDay(e.id, d, { finalize: true }); updated++; continue; }
      if (lv && lv.days >= 1) { run(`INSERT INTO staff_attendance(employee_id, date, status, source) VALUES (?,?,'L','leave') ON CONFLICT(employee_id, date) DO UPDATE SET status = CASE WHEN staff_attendance.source = 'manual' THEN staff_attendance.status ELSE 'L' END`, e.id, d); updated++; continue; }
      run(`INSERT INTO staff_attendance(employee_id, date, status, source) VALUES (?,?,?, 'system') ON CONFLICT(employee_id, date) DO NOTHING`, e.id, d, 'A'); updated++;   // half-day leave + no punches: the other half is absent, payroll nets the leave half off
    }
  });
  return { date: d, skipped: false, updated };
}

export { minutesToHhmm };
