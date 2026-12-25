import { useMemo, useState } from 'react';
import { Badge } from './ui.jsx';
import { clock, fdate, hm } from '../lib/format.js';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const LEGEND = [['P', 'Present'], ['late', 'Late'], ['half', 'Half day'], ['A', 'Absent'], ['L', 'On leave'], ['hol', 'Holiday'], ['off', 'Weekly off']];

/**
 * One staff member's month as a calendar: green present, amber late, orange half day, red absent, purple leave,
 * blue holiday, striped weekly off. Click a day to see the punches' details underneath.
 * `report` is what /hr/attendance/monthly (one row) and /hr/my/attendance return as `month`.
 */
export default function AttendanceCalendar({ month, report }) {
  const [pick, setPick] = useState(null);
  const grace = report.shift?.grace_minutes ?? 5;
  const byDate = useMemo(() => Object.fromEntries((report.days || []).map((d) => [d.date, d])), [report]);
  const offs = useMemo(() => Object.fromEntries((report.off_days || []).map((d) => [d.date, d])), [report]);
  const [y, m] = month.split('-').map(Number); const count = new Date(y, m, 0).getDate(); const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const today = report.today; const cells = [];
  for (let i = 0; i < lead; i++) cells.push({ blank: true, key: `b${i}` });
  for (let n = 1; n <= count; n++) {
    const date = `${month}-${String(n).padStart(2, '0')}`; const row = byDate[date]; const off = offs[date]; const future = today && date > today; const before = report.joined && date < report.joined;
    let cls = ''; let label = ''; let note = '';
    if (before) { cls = 'blank'; }
    else if (row?.status === 'P') { const late = row.late_minutes > grace; cls = late ? 'late' : 'P'; label = late ? `Late ${row.late_minutes}m` : 'Present'; }
    else if (row?.status === 'H') { cls = 'half'; label = 'Half day'; }
    else if (row?.status === 'A') { cls = 'A'; label = 'Absent'; }
    else if (row?.status === 'L') { cls = 'L'; label = 'On leave'; }
    else if (off) { cls = off.off === 'holiday' ? 'hol' : 'off'; label = off.off === 'holiday' ? (off.name || 'Holiday') : 'Weekly off'; }
    else if (!future && date !== today) { cls = ''; label = 'No record'; }
    if (row?.first_in) note = `${clock(row.first_in)}${row.last_out ? `-${clock(row.last_out)}` : ''}`;
    cells.push({ date, n, cls, label, note, row, off, future, today: date === today });
  }
  const sel = pick && cells.find((c) => c.date === pick);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="legend">{LEGEND.map(([c, l]) => <span key={c}><i className={`acal-cell ${c}`} style={{ minHeight: 0, padding: 0 }} />{l}</span>)}</div>
      <div className="acal" role="grid" aria-label={`Attendance for ${month}`}>
        <div className="acal-head" role="row">{WEEK.map((d) => <div key={d} role="columnheader">{d}</div>)}</div>
        <div className="acal-grid">{cells.map((c) => c.blank ? <div key={c.key} className="acal-cell blank" /> : (
          <button type="button" key={c.date} role="gridcell" className={`acal-cell ${c.cls} ${c.future ? 'future' : ''} ${c.today ? 'today' : ''} ${c.row || c.off ? 'pick' : ''}`} onClick={() => (c.row || c.off) && setPick(c.date === pick ? null : c.date)} aria-label={`${fdate(c.date)}: ${c.label || 'nothing recorded'}`}>
            <span className="d">{c.n}</span>{c.label && <span className="t">{c.label}</span>}{c.note && <span className="m">{c.note}</span>}
          </button>))}</div>
      </div>
      {sel && <div className="card" style={{ background: 'var(--surface-2)' }}>
        <div className="row between"><b>{fdate(sel.date)}</b><Badge tone={{ P: 'ok', late: 'warn', half: 'warn', A: 'bad', L: 'info', hol: 'info', off: 'gray' }[sel.cls] || 'gray'}>{sel.label}</Badge></div>
        {sel.row ? <div className="small" style={{ marginTop: 8, lineHeight: 1.8 }}>Check-in <b>{clock(sel.row.first_in)}</b> · Check-out <b>{sel.row.missed_out ? 'not recorded' : clock(sel.row.last_out)}</b> · Worked <b>{hm(sel.row.worked_minutes)}</b>{sel.row.late_minutes > grace ? <> · <span style={{ color: 'var(--bad)' }}>{sel.row.late_minutes} minutes after the shift began</span></> : null}</div>
          : <div className="small muted" style={{ marginTop: 8 }}>{sel.off?.off === 'holiday' ? `Holiday: ${sel.off.name || 'school closed'}` : 'Weekly off. No attendance is expected.'}</div>}
      </div>}
    </div>
  );
}
