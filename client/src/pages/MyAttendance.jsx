import { useCallback, useState } from 'react';
import { Clock, LogIn, LogOut, Timer } from 'lucide-react';
import { api } from '../lib/api.js';
import { useFetch, useInterval } from '../lib/hooks.js';
import { cap, clock, fdate, hm, today } from '../lib/format.js';
import { Alert, Badge, Button, Card, ErrorBox, Input, Loading, PageHead, Stat, StatusBadge, Table, useToast } from '../components/ui.jsx';
import FaceCapture from '../components/FaceCapture.jsx';
import AttendanceCalendar from '../components/AttendanceCalendar.jsx';
import { Trash2 } from 'lucide-react';
import { useConfirm } from '../components/ui.jsx';

const where = () => new Promise((resolve) => {
  if (!navigator.geolocation) { resolve({}); return; }
  navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), () => resolve({}), { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 });
});

/** A staff member's own day: face check-in / check-out, working hours, and the month's attendance. */
export default function MyAttendance() {
  const toast = useToast(); const [ask, askNode] = useConfirm(); const [month, setMonth] = useState(today().slice(0, 7)); const { data, loading, error, reload } = useFetch(`/hr/my/attendance?month=${month}`, [month]);
  const [busy, setBusy] = useState(false); const [last, setLast] = useState(null); const [again, setAgain] = useState(0);
  const guide = useCallback((blob, w, h) => { const fd = new FormData(); fd.append('image', blob, 'f.jpg'); fd.append('w', w); fd.append('h', h); return api.upload('/biometric/guide', fd); }, []);
  useInterval(reload, 60000);
  const punch = async (blob) => {
    setBusy(true);
    try {
      const pos = await where(); const fd = new FormData(); fd.append('image', blob, 'face.jpg'); if (pos.lat != null) { fd.append('lat', pos.lat); fd.append('lng', pos.lng); }
      const r = await api.upload('/biometric/punch-face', fd); setLast(r); toast(r.message, r.late ? 'bad' : 'ok'); reload();
    } catch (e) { toast(e.message, 'bad'); setAgain((n) => n + 1); } finally { setBusy(false); }
  };
  const forget = async () => {
    if (!(await ask({ title: 'Remove your face data?', message: 'Your saved face photos are deleted from the face service. You will not be able to check in with your face until the school office enrols you again.', confirm: 'Remove', danger: true }))) return;
    try { await api.del('/biometric/my-face'); toast('Your face data was removed'); reload(); } catch (e) { toast(e.message, 'bad'); }
  };
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!data?.employee) return <><PageHead title="My attendance" /><Alert tone="warn">No HR record is linked to your account yet. Ask the school office to link it.</Alert></>;
  const { employee: e, today: t, month: m } = data; const inside = t.state === 'in';
  return (
    <>
      <PageHead title="My attendance" sub={`${e.name} · ${e.emp_code} · shift ${m.shift.start}-${m.shift.end}`}><Badge tone={inside ? 'ok' : 'gray'}>{inside ? 'Checked in' : t.state === 'out' ? 'Checked out' : 'Not checked in'}</Badge></PageHead>
      <div className="grid g4" style={{ margin: '14px 0' }}>
        <Stat icon={LogIn} label="Check-in" value={clock(t.first_in)} sub={t.late_minutes > m.shift.grace_minutes ? `${t.late_minutes} min late` : 'On time'} tone={t.late_minutes > m.shift.grace_minutes ? 'bad' : undefined} />
        <Stat icon={LogOut} label="Last check-out" value={inside ? '-' : clock(t.last_out)} sub={inside ? 'Still inside' : ''} /><Stat icon={Timer} label="Worked today" value={hm(t.worked_minutes)} sub={inside ? 'counting' : ''} />
        <Stat icon={Clock} label="Month: present / half / absent" value={`${m.summary.present} / ${m.summary.half} / ${m.summary.absent}`} sub={`${hm(m.summary.worked_minutes)} worked`} />
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.3fr)', alignItems: 'start' }}>
        <Card title={inside ? 'Check out with your face' : 'Check in with your face'}>
          {!e.has_face && <Alert tone="warn">Your face is not enrolled yet. Ask the school office to take your photos first.</Alert>}
          <FaceCapture autoStart guide={guide} oneShot resetKey={again} onCapture={punch} busy={busy} actionLabel={inside ? 'Check out' : 'Check in'}>{last && <Alert tone={last.late ? 'warn' : 'ok'}>{last.message} at {clock(last.at)}{last.outside_campus ? '. You are outside the campus area.' : ''}</Alert>}</FaceCapture>
          <p className="muted small" style={{ marginTop: 10 }}>Look straight at the camera in good light. Only your own face is accepted. Your location is read only to confirm that you are at school.</p>
          {e.has_face && <Button size="sm" variant="ghost" icon={Trash2} onClick={forget}>Remove my face data</Button>}
        </Card>
        <Card title="Today's punches" pad={false}><Table rows={t.punches} empty="No punches yet today" columns={[{ title: 'Time', render: (p) => clock(p.punched_at) }, { title: '', render: (p) => <Badge tone={p.kind === 'in' ? 'ok' : 'info'}>{p.kind === 'in' ? 'In' : 'Out'}</Badge> }, { title: 'How', render: (p) => cap(p.source) }, { title: '', render: (p) => (p.outside_campus ? <Badge tone="warn">outside campus</Badge> : '') }]} /></Card>
      </div>
      <Card title="My month at a glance" action={<Input type="month" value={month} max={today().slice(0, 7)} onChange={setMonth} aria-label="Month for calendar" />}><AttendanceCalendar month={month} report={m} /></Card>
      <Card title="Attendance record" className="mt" action={<Input type="month" value={month} max={today().slice(0, 7)} onChange={setMonth} aria-label="Month" />} pad={false}>
        <Table rows={m.days} rowKey="date" empty="No attendance recorded for this month" columns={[{ title: 'Date', render: (d) => fdate(d.date) }, { title: 'Status', render: (d) => <StatusBadge status={d.status} label={{ P: 'Present', H: 'Half day', A: 'Absent', L: 'On leave' }[d.status] || d.status} /> },
          { title: 'In', render: (d) => clock(d.first_in) }, { title: 'Out', render: (d) => (d.missed_out ? <span className="muted">not recorded</span> : clock(d.last_out)) }, { title: 'Worked', align: 'right', render: (d) => hm(d.worked_minutes) }, { title: 'Late', align: 'right', render: (d) => (d.late_minutes > m.shift.grace_minutes ? <span style={{ color: 'var(--bad)' }}>{d.late_minutes} min</span> : '-') }]} />
      </Card>
      {askNode}
    </>
  );
}
