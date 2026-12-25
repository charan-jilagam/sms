import { useCallback, useState } from 'react';
import { Download, Fingerprint, KeyRound, Plus, RefreshCw, Trash2, UserCheck } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, useInterval, usePageTab } from '../lib/hooks.js';
import { cap, clock, fdate, hm, today } from '../lib/format.js';
import { Alert, Badge, Button, Card, ErrorBox, FormModal, Input, Loading, Modal, PageHead, Select, Stat, StatusBadge, Table, Tabs, useConfirm, useToast } from '../components/ui.jsx';
import FaceCapture from '../components/FaceCapture.jsx';
import AttendanceCalendar from '../components/AttendanceCalendar.jsx';

const STATE = { in: ['ok', 'Inside'], out: ['info', 'Left'], not_in: ['warn', 'Not in yet'], on_leave: ['gray', 'On leave'], off: ['gray', 'Day off'] };
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];

export function LiveBoard({ type = 'teacher' }) {
  const [t, setT] = useState(type); const { data, loading, error, reload } = useFetch(`/hr/live?type=${t}`, [t]); useInterval(reload, 30000);
  const s = data?.summary || {};
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}><Select value={t} onChange={setT} options={[{ value: 'teacher', label: 'Teaching staff' }, { value: 'all', label: 'All staff' }]} aria-label="Staff group" /><span className="grow" /><span className="muted small">{data ? `As of ${clock(data.at)} · refreshes every 30 s` : ''}</span><Button icon={RefreshCw} onClick={reload} aria-label="Refresh" /></div>
      <div className="grid g4" style={{ marginBottom: 14 }}><Stat label="Inside now" value={s.in ?? '-'} tone="ok" /><Stat label="Left for the day" value={s.out ?? '-'} /><Stat label="Not in yet" value={s.not_in ?? '-'} tone="warn" /><Stat label="Late today" value={s.late ?? '-'} tone="bad" sub={`${s.on_leave ?? 0} on leave`} /></div>
      <ErrorBox error={error} retry={reload} />
      <Card pad={false}><Table loading={loading && !data} rows={data?.rows} rowKey="employee_id" empty="No staff" columns={[
        { title: 'Staff', render: (r) => <div><b>{r.name}</b><div className="muted small">{r.emp_code}{r.designation ? ` · ${r.designation}` : ''}</div></div> }, { title: 'Shift', render: (r) => r.shift },
        { title: 'Status', render: (r) => <span><i className={`state-dot ${r.state === 'not_in' && r.not_in_yet_late ? 'late' : r.state}`} />{r.state === 'not_in' && r.not_in_yet_late ? 'Late, not in yet' : STATE[r.state][1]}{r.on_half_leave ? ' · half-day leave' : ''}</span> },
        { title: 'Check-in', render: (r) => (r.first_in ? <span>{clock(r.first_in)}{r.is_late && <Badge tone="bad">{r.late_minutes} min late</Badge>}</span> : '-') }, { title: 'Last punch', render: (r) => (r.last_punch ? `${r.last_punch.kind === 'in' ? 'In' : 'Out'} ${clock(r.last_punch.at)}` : '-') },
        { title: 'Worked', align: 'right', render: (r) => hm(r.worked_minutes) }, { title: 'Face', render: (r) => (r.has_face ? <Badge tone="ok">enrolled</Badge> : <Badge tone="warn">not enrolled</Badge>) }]} /></Card>
    </>
  );
}

function ManualPunch({ onClose, onSaved }) {
  const emps = useFetch('/hr/employees?status=active'); const [f, setF] = useState({ employee_id: '', at: '', direction: '', note: '' }); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return <FormModal title="Add a missed punch" size="narrow" onClose={onClose} onSubmit={async () => { await api.post('/hr/punches', { employee_id: Number(f.employee_id), at: f.at ? f.at.replace('T', ' ') : undefined, direction: f.direction || undefined, note: f.note }); onSaved(); }}>
    <Select label="Staff member *" value={f.employee_id} onChange={set('employee_id')} placeholder="Choose" options={(emps.data?.rows || []).map((e) => ({ value: e.id, label: `${e.name} (${e.emp_code})` }))} required />
    <Input label="Date and time" type="datetime-local" value={f.at} onChange={set('at')} hint="Leave empty for right now" /><Select label="Direction" value={f.direction} onChange={set('direction')} placeholder="Automatic (in, then out)" options={[{ value: 'in', label: 'Check-in' }, { value: 'out', label: 'Check-out' }]} />
    <Input label="Reason *" value={f.note} onChange={set('note')} required maxLength={160} placeholder="Forgot to punch, camera down" />
  </FormModal>;
}

function Punches({ admin }) {
  const toast = useToast(); const [ask, node] = useConfirm(); const [d, setD] = useState(today()); const { data, loading, error, reload } = useFetch(`/hr/punches?date=${d}`, [d]); const [add, setAdd] = useState(false);
  const del = async (p) => { if (!(await ask({ title: 'Delete this punch?', message: `${p.name} at ${clock(p.punched_at)}. The day is recalculated.`, confirm: 'Delete', danger: true }))) return; try { await api.del(`/hr/punches/${p.id}`); reload(); } catch (e) { toast(e.message, 'bad'); } };
  return <>
    <div className="row" style={{ marginBottom: 12 }}><Input type="date" max={today()} value={d} onChange={setD} aria-label="Date" /><span className="grow" /><Button icon={Download} onClick={() => api.download(`/hr/punches?date=${d}&format=csv`, `punches-${d}.csv`).catch((e) => toast(e.message, 'bad'))}>CSV</Button>{admin && <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Add missed punch</Button>}</div>
    <ErrorBox error={error} retry={reload} />
    <Card pad={false}><Table loading={loading} rows={data?.rows} empty="No punches on this day" columns={[{ title: 'Time', render: (p) => <b>{clock(p.punched_at)}</b> }, { title: 'Staff', render: (p) => <div><b>{p.name}</b><div className="muted small">{p.emp_code}</div></div> }, { title: '', render: (p) => <Badge tone={p.kind === 'in' ? 'ok' : 'info'}>{p.kind === 'in' ? 'In' : 'Out'}</Badge> },
      { title: 'Source', render: (p) => cap(p.source) }, { title: 'Match', render: (p) => (p.confidence ? `${Math.round(p.confidence * 100)}%` : '-') }, { title: 'Where', render: (p) => (p.outside_campus ? <Badge tone="warn">outside campus</Badge> : p.lat != null ? 'on campus' : '-') }, { title: 'Note', render: (p) => p.note || '' },
      { title: '', render: (p) => admin && <Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete punch" onClick={() => del(p)} /> }]} /></Card>
    {add && <ManualPunch onClose={() => setAdd(false)} onSaved={() => { setAdd(false); toast('Punch added'); reload(); }} />}{node}
  </>;
}

function Monthly() {
  const toast = useToast(); const [month, setMonth] = useState(today().slice(0, 7)); const [type, setType] = useState(''); const url = `/hr/attendance/monthly?month=${month}${type ? `&type=${type}` : ''}`; const { data, loading, error, reload } = useFetch(url); const [open, setOpen] = useState(null);
  return <>
    <div className="row" style={{ marginBottom: 12 }}><Input type="month" value={month} max={today().slice(0, 7)} onChange={setMonth} aria-label="Month" /><Select value={type} onChange={setType} placeholder="All staff" options={[{ value: 'teacher', label: 'Teachers' }, { value: 'admin_staff', label: 'Office staff' }, { value: 'finance', label: 'Accounts' }, { value: 'driver', label: 'Drivers' }]} /><span className="grow" />
      <Button icon={Download} onClick={() => api.download(`${url}&format=csv`, `staff-attendance-${month}.csv`).catch((e) => toast(e.message, 'bad'))}>CSV</Button></div>
    <ErrorBox error={error} retry={reload} />
    <Card pad={false}><Table loading={loading} rows={data?.rows?.map((r) => ({ ...r, id: r.employee.id }))} empty="No staff" onRowClick={setOpen} columns={[{ title: 'Staff', render: (r) => <div><b>{r.employee.name}</b><div className="muted small">{r.employee.emp_code} · {r.shift.start}-{r.shift.end}</div></div> },
      { title: 'Present', align: 'right', render: (r) => r.summary.present }, { title: 'Half', align: 'right', render: (r) => r.summary.half }, { title: 'Absent', align: 'right', render: (r) => r.summary.absent }, { title: 'Leave', align: 'right', render: (r) => r.summary.leave },
      { title: 'Late days', align: 'right', render: (r) => (r.summary.late_days ? <span style={{ color: 'var(--bad)' }}>{r.summary.late_days}</span> : 0) }, { title: 'Hours worked', align: 'right', render: (r) => r.summary.worked_hours }]} /></Card>
    {open && <Modal title={`${open.employee.name}: ${month}`} size="wide" onClose={() => setOpen(null)}><div className="grid g4" style={{ marginBottom: 14 }}><Stat label="Present" value={open.summary.present} tone="ok" /><Stat label="Late days" value={open.summary.late_days || 0} tone={open.summary.late_days ? 'warn' : undefined} /><Stat label="Half days" value={open.summary.half} /><Stat label="Absent" value={open.summary.absent} tone={open.summary.absent ? 'bad' : undefined} /></div><AttendanceCalendar month={month} report={open} /><h4 style={{ margin: '18px 0 8px' }}>Day by day</h4><Table rows={open.days} rowKey="date" empty="No attendance recorded" columns={[{ title: 'Date', render: (d) => fdate(d.date) }, { title: 'Status', render: (d) => <StatusBadge status={d.status} label={{ P: 'Present', H: 'Half day', A: 'Absent', L: 'On leave' }[d.status]} /> }, { title: 'In', render: (d) => clock(d.first_in) }, { title: 'Out', render: (d) => (d.missed_out ? 'not recorded' : clock(d.last_out)) }, { title: 'Worked', align: 'right', render: (d) => hm(d.worked_minutes) }, { title: 'Late', align: 'right', render: (d) => (d.late_minutes > open.shift.grace_minutes ? `${d.late_minutes} min` : '-') }, { title: 'Source', render: (d) => cap(d.source) }]} /></Modal>}
  </>;
}

function ShiftForm({ s, onClose, onSaved }) {
  const [f, setF] = useState({ name: s?.name || '', start_time: s?.start_time || '08:30', end_time: s?.end_time || '16:30', grace_minutes: s?.grace_minutes ?? 5, min_full_minutes: s?.min_full_minutes ?? 360, min_half_minutes: s?.min_half_minutes ?? 180, work_days: s?.work_days || '1,2,3,4,5,6' });
  const days = String(f.work_days).split(',').filter(Boolean); const toggle = (d) => setF((x) => ({ ...x, work_days: (days.includes(String(d)) ? days.filter((y) => y !== String(d)) : [...days, String(d)]).join(',') }));
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return <FormModal title={s ? `Edit ${s.name}` : 'New shift'} onClose={onClose} onSubmit={async () => { const b = { ...f, grace_minutes: Number(f.grace_minutes), min_full_minutes: Number(f.min_full_minutes), min_half_minutes: Number(f.min_half_minutes) }; if (s) await api.put(`/hr/shifts/${s.id}`, b); else await api.post('/hr/shifts', b); onSaved(); }}>
    <Input label="Name *" value={f.name} onChange={set('name')} required />
    <div className="form-grid"><Input label="Starts" type="time" value={f.start_time} onChange={set('start_time')} required /><Input label="Ends" type="time" value={f.end_time} onChange={set('end_time')} required />
      <Input label="Grace (minutes)" type="number" min="0" max="120" value={f.grace_minutes} onChange={set('grace_minutes')} hint="A check-in later than this raises the late pop-up" /><div />
      <Input label="Minutes for a full day" type="number" min="30" value={f.min_full_minutes} onChange={set('min_full_minutes')} /><Input label="Minutes for a half day" type="number" min="15" value={f.min_half_minutes} onChange={set('min_half_minutes')} /></div>
    <div><div className="small bold" style={{ marginBottom: 6 }}>Working days</div><div className="row">{DAYS.map(([d, l]) => <button type="button" key={d} className={`chip ${days.includes(String(d)) ? 'on' : ''}`} onClick={() => toggle(d)}>{l}</button>)}</div></div>
  </FormModal>;
}

function Shifts() {
  const toast = useToast(); const [ask, node] = useConfirm(); const { data, loading, error, reload } = useFetch('/hr/shifts'); const [edit, setEdit] = useState(null);
  const del = async (s) => { if (!(await ask({ title: `Delete ${s.name}?`, message: 'Only shifts with no staff can be deleted.', confirm: 'Delete', danger: true }))) return; try { await api.del(`/hr/shifts/${s.id}`); reload(); } catch (e) { toast(e.message, 'bad'); } };
  return <>
    <div className="row" style={{ marginBottom: 12 }}><span className="muted small grow">Staff timings. A staff member checking in later than the grace minutes triggers the late pop-up for the admin. Assign shifts on the staff record in HRMS.</span><Button variant="primary" icon={Plus} onClick={() => setEdit({})}>New shift</Button></div>
    <ErrorBox error={error} retry={reload} />
    <Card pad={false}><Table loading={loading} rows={data?.rows} columns={[{ title: 'Shift', render: (s) => <div><b>{s.name}</b> {s.is_default ? <Badge tone="info">default</Badge> : null}</div> }, { title: 'Timing', render: (s) => `${s.start_time} - ${s.end_time}` }, { title: 'Grace', align: 'right', render: (s) => `${s.grace_minutes} min` },
      { title: 'Full / half day', render: (s) => `${hm(s.min_full_minutes)} / ${hm(s.min_half_minutes)}` }, { title: 'Days', render: (s) => String(s.work_days).split(',').map((d) => DAYS.find((x) => String(x[0]) === d)?.[1]).filter(Boolean).join(' ') }, { title: 'Staff', align: 'right', render: (s) => s.staff },
      { title: '', render: (s) => <div className="row end" style={{ flexWrap: 'nowrap' }}><Button size="sm" variant="ghost" onClick={() => setEdit(s)}>Edit</Button>{!s.is_default && !s.staff && <Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete" onClick={() => del(s)} />}</div> }]} /></Card>
    {edit && <ShiftForm s={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); toast('Shift saved'); reload(); }} />}{node}
  </>;
}

function LeavePolicy() {
  const toast = useToast(); const { data, loading, error, reload } = useFetch('/hr/leave-policy'); const { settings, reloadSettings } = useAuth(); const [lm, setLm] = useState(null);
  const save = async (t, patch) => { try { await api.put(`/hr/leave-policy/${t.code}`, patch); toast('Saved'); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const saveSetting = async (k, v) => { try { await api.put('/system/settings', { [k]: String(v) }); await reloadSettings(); toast('Saved'); reload(); } catch (e) { toast(e.message, 'bad'); } };
  return <>
    <Alert>Each staff member gets these paid days every leave year. Leave beyond the quota, and all <b>leave without pay</b>, becomes <b>loss of pay (LOP)</b> and is deducted from that month's salary. Half-day leave counts as 0.5.</Alert>
    <ErrorBox error={error} retry={reload} />
    <Card title="Leave types" pad={false} className="mt"><Table loading={loading} rows={data?.types} rowKey="code" columns={[{ title: 'Leave', render: (t) => <b>{t.name}</b> }, { title: 'Paid days per year', align: 'right', render: (t) => (t.paid ? <input className="input" type="number" min="0" max="366" step="0.5" style={{ width: 90, textAlign: 'right' }} defaultValue={t.annual_quota} aria-label={`${t.name} quota`} onBlur={(e) => Number(e.target.value) !== t.annual_quota && save(t, { annual_quota: Number(e.target.value) })} /> : <span className="muted">always LOP</span>) },
      { title: 'Half-day allowed', render: (t) => <input type="checkbox" checked={!!t.allow_half_day} onChange={(e) => save(t, { allow_half_day: e.target.checked })} aria-label={`Half day for ${t.name}`} /> }]} /></Card>
    <div className="form-grid" style={{ marginTop: 14, maxWidth: 640 }}>
      <Select label="Leave year starts in" value={lm ?? settings.leave_year_start_month ?? data?.leave_year_start_month ?? 4} onChange={(v) => { setLm(v); saveSetting('leave_year_start_month', v); }} options={Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: new Date(2000, i, 1).toLocaleString('en', { month: 'long' }) }))} />
      <Input label="Late marks that cost a half day" type="number" min="0" max="31" defaultValue={settings.late_marks_for_half_day ?? data?.late_marks_for_half_day ?? 0} hint="0 turns this off. Example: 3 late days in a month = half day LOP" onBlur={(e) => saveSetting('late_marks_for_half_day', e.target.value || 0)} />
    </div>
  </>;
}

function Enroll({ emp, onClose, onDone }) {
  const guide = useCallback((blob, w, h) => { const fd = new FormData(); fd.append('image', blob, 'f.jpg'); fd.append('w', w); fd.append('h', h); return api.upload('/biometric/guide', fd); }, []);
  const toast = useToast(); const [shots, setShots] = useState([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const steps = ['Look straight at the camera', 'Turn your head a little to the left', 'Turn your head a little to the right'];
  const send = async () => { setBusy(true); setErr(''); try { const fd = new FormData(); shots.forEach((b, i) => fd.append('photos', b, `p${i}.jpg`)); const r = await api.upload(`/biometric/enroll/${emp.employee_id}`, fd); toast(`Face enrolled (${r.enrolled} photo${r.enrolled === 1 ? '' : 's'} used)`); onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return <Modal title={`Enrol face: ${emp.name}`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!shots.length} onClick={send}>Enrol {shots.length} photo{shots.length === 1 ? '' : 's'}</Button></>}>
    <p style={{ marginTop: 0 }}>Take up to 3 clear photos, one face only. Staff member code: <b>{emp.biometric_code}</b></p>
    {err && <Alert tone="bad">{err}</Alert>}
    {shots.length < 3 ? <FaceCapture autoStart guide={guide} cooldownMs={2200} paused={shots.length >= 3} onCapture={(b) => setShots((s) => (s.length >= 3 ? s : [...s, b]))} actionLabel={`Take photo ${shots.length + 1}`}><Alert>{steps[shots.length]}</Alert></FaceCapture> : <Alert tone="ok">Three photos taken. Press Enrol.</Alert>}
    <div className="row" style={{ marginTop: 10 }}>{shots.map((b, i) => <div key={i} className="row"><img alt={`Photo ${i + 1}`} src={URL.createObjectURL(b)} style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 10 }} /><Button size="sm" variant="ghost" onClick={() => setShots((s) => s.filter((_, j) => j !== i))}>Retake</Button></div>)}</div>
  </Modal>;
}

function Biometric() {
  const toast = useToast(); const cfg = useFetch('/biometric/config'); const status = useFetch('/biometric/status'); const enr = useFetch('/biometric/enrollment'); const [f, setF] = useState(null); const [key, setKey] = useState(''); const [emp, setEmp] = useState(null); const [busy, setBusy] = useState(false);
  const [ask, askNode] = useConfirm();
  const dropFace = async (r) => {
    if (!(await ask({ title: `Delete the face of ${r.name}?`, message: 'The saved face photos are removed from the face service. They can be enrolled again later. Past attendance is not changed.', confirm: 'Delete face', danger: true }))) return;
    try { await api.del(`/biometric/enroll/${r.employee_id}`); toast('Face data deleted'); enr.reload(); cfg.reload(); } catch (e) { toast(e.message, 'bad'); }
  };
  const c = cfg.data; const form = f || (c && { frs_url: c.frs_url, api_key: '', min_similarity: c.min_similarity, campus_lat: c.campus.lat ?? '', campus_lng: c.campus.lng ?? '', campus_radius_m: c.campus.radius_m ?? 300, require_campus: c.require_campus });
  const set = (k) => (v) => setF({ ...form, [k]: v });
  const save = async () => { setBusy(true); try { const b = { ...form, min_similarity: Number(form.min_similarity), campus_radius_m: Number(form.campus_radius_m) }; if (!b.api_key) delete b.api_key; await api.put('/biometric/config', b); toast('Saved'); setF(null); cfg.reload(); status.reload(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); } };
  const rotate = async () => { try { const r = await api.post('/biometric/device-key/rotate', {}); setKey(r.device_key); cfg.reload(); } catch (e) { toast(e.message, 'bad'); } };
  const useMyLocation = () => navigator.geolocation?.getCurrentPosition((p) => setF({ ...form, campus_lat: p.coords.latitude.toFixed(6), campus_lng: p.coords.longitude.toFixed(6) }), () => toast('Could not read your location', 'bad'));
  if (cfg.loading && !c) return <Loading />;
  const st = status.data;
  return <>
    <ErrorBox error={cfg.error} retry={cfg.reload} />
    <Alert tone={st?.reachable ? 'ok' : 'warn'}>{!st ? 'Checking the face recognition service…' : !st.configured ? 'Face recognition is not connected yet. Set FRS_URL and FRS_API_KEY in the server .env (or enter the address below), then restart the server.' : st.reachable ? 'Face recognition service is connected and the API key is accepted.' : `The face recognition service is not ready${st.error ? `: ${st.error}` : ''}`} <Button size="sm" onClick={status.reload}>Check again</Button></Alert>
    {form && <div className="grid g2" style={{ marginTop: 14, alignItems: 'start' }}>
      <Card title="Face recognition service"><div className="stack">
        {c.from_env
          ? <Alert tone="ok">The service address and API key come from the server <b>.env</b> file (<span className="mono">FRS_URL</span>, <span className="mono">FRS_API_KEY</span>): <span className="mono">{c.frs_url}</span>. Change them there and restart the server.</Alert>
          : <><Input label="Service address" placeholder="http://localhost:8000" value={form.frs_url} onChange={set('frs_url')} hint="Better: set FRS_URL and FRS_API_KEY in the server .env file so every school uses them." />
            <Input label="API key" type="password" autoComplete="new-password" value={form.api_key} onChange={set('api_key')} placeholder={c.has_api_key ? 'Saved. Type to replace' : ''} /></>}
        <Input label="Minimum match (0.2 to 0.99)" type="number" step="0.01" min="0.2" max="0.99" value={form.min_similarity} onChange={set('min_similarity')} hint="Higher is stricter. 0.5 is a good start." />
        <p className="muted small" style={{ margin: 0 }}>Only teachers and staff are enrolled. Students are never enrolled or recognised. Face data stays in your service.</p></div></Card>
      <Card title="Campus location (OpenStreetMap)"><div className="stack">
        <div className="form-grid"><Input label="Latitude" type="number" step="any" value={form.campus_lat} onChange={set('campus_lat')} /><Input label="Longitude" type="number" step="any" value={form.campus_lng} onChange={set('campus_lng')} /></div>
        <div className="row"><Button size="sm" onClick={useMyLocation}>Use my current location</Button><Input label="" type="number" min="30" max="5000" value={form.campus_radius_m} onChange={set('campus_radius_m')} style={{ width: 110 }} aria-label="Radius in metres" /><span className="muted small">metres around the school</span></div>
        <label className="row small"><input type="checkbox" checked={!!form.require_campus} onChange={(e) => set('require_campus')(e.target.checked)} /> Staff must be on campus to punch with their phone</label></div></Card>
    </div>}
    <div className="row" style={{ margin: '14px 0' }}><Button variant="primary" loading={busy} onClick={save} disabled={!f}>Save settings</Button>{f && <Button onClick={() => setF(null)}>Discard</Button>}</div>
    <Card title="Wall-mounted kiosk or fingerprint machine" action={<Button size="sm" icon={KeyRound} onClick={rotate}>{c?.device_key_set ? 'Replace device key' : 'Create device key'}</Button>}>
      {key ? <Alert tone="ok">Copy this key now. It is shown only once: <b className="mono">{key}</b></Alert> : <p className="muted small" style={{ margin: 0 }}>{c?.device_key_set ? 'A device key is set. Open /kiosk on a tablet at the gate and enter it there.' : 'Create a key for a shared tablet (page /kiosk) or any machine that can call the punch URL.'}</p>}
    </Card>
    <Card title={`Enrolment (${c?.enrolled ?? 0} of ${c?.active_staff ?? 0} staff)`} pad={false} className="mt"><Table loading={enr.loading} rows={enr.data?.rows} rowKey="employee_id" columns={[{ title: 'Staff', render: (r) => <div><b>{r.name}</b><div className="muted small">{r.emp_code} · {cap(r.type)}</div></div> }, { title: 'Code', render: (r) => <span className="mono">{r.biometric_code || '-'}</span> },
      { title: 'Face', render: (r) => (r.face_enrolled_at ? <Badge tone="ok">enrolled</Badge> : <Badge tone="warn">not enrolled</Badge>) }, { title: '', render: (r) => <div className="row end" style={{ flexWrap: 'nowrap' }}><Button size="sm" icon={Fingerprint} disabled={!st?.reachable || !r.biometric_code} onClick={() => setEmp(r)}>{r.face_enrolled_at ? 'Re-enrol' : 'Enrol face'}</Button>{r.face_enrolled_at && <Button size="sm" variant="ghost" icon={Trash2} disabled={!st?.reachable} onClick={() => dropFace(r)}>Delete face</Button>}</div> }]} /></Card>
    {askNode}
    {emp && <Enroll emp={emp} onClose={() => setEmp(null)} onDone={() => { setEmp(null); enr.reload(); cfg.reload(); }} />}
  </>;
}

export default function StaffAttendance() {
  const { user } = useAuth(); const admin = user.role === 'admin'; const [tab, setTab] = usePageTab('staffatt', 'today');
  const all = [{ id: 'today', label: 'Today' }, { id: 'punches', label: 'Punch log' }, { id: 'monthly', label: 'Monthly' }, ...(admin ? [{ id: 'shifts', label: 'Timings' }, { id: 'leave', label: 'Leave policy' }, { id: 'bio', label: 'Face attendance setup' }] : [])];
  const cur = all.some((t) => t.id === tab) ? tab : 'today';
  return (
    <>
      <PageHead title="Staff attendance" sub="Check-in, check-out and working hours from face punches. Feeds payroll."><Badge tone="info"><UserCheck size={13} /> Teachers only (not students)</Badge></PageHead>
      <div style={{ marginBottom: 16 }}><Tabs tabs={all} value={cur} onChange={setTab} /></div>
      {cur === 'today' && <LiveBoard />}{cur === 'punches' && <Punches admin={admin} />}{cur === 'monthly' && <Monthly />}{cur === 'shifts' && <Shifts />}{cur === 'leave' && <LeavePolicy />}{cur === 'bio' && <Biometric />}
    </>
  );
}
