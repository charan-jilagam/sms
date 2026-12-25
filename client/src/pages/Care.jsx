import { useEffect, useState } from 'react';
import { ArrowLeft, HeartPulse, Plus, Ruler, Stethoscope, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useChild } from '../lib/child.jsx';
import { useFetch, useLocalState, usePageTab } from '../lib/hooks.js';
import { cap, fdate, today } from '../lib/format.js';
import { Alert, Badge, Button, Card, Empty, ErrorBox, FormModal, Input, Loading, PageHead, Select, Table, Tabs, Textarea, useToast } from '../components/ui.jsx';
import { LineChart } from '../components/charts.jsx';

const DIET = [{ value: 'veg', label: 'Vegetarian' }, { value: 'non_veg', label: 'Non-vegetarian' }, { value: 'egg', label: 'Eggetarian' }, { value: 'vegan', label: 'Vegan' }];
const bmiTone = (b) => (b == null ? 'gray' : b < 14 ? 'warn' : b > 25 ? 'warn' : 'ok');

function MeasureForm({ studentId, onClose, onSaved }) {
  const [f, setF] = useState({ measured_on: today(), height_cm: '', weight_kg: '', notes: '' }); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return <FormModal title="Record height and weight" size="narrow" onClose={onClose} onSubmit={async () => { await api.post(`/care/students/${studentId}/measurements`, { ...f, height_cm: f.height_cm || null, weight_kg: f.weight_kg || null }); onSaved(); }}>
    <Input label="Date" type="date" max={today()} value={f.measured_on} onChange={set('measured_on')} required />
    <div className="form-grid"><Input label="Height (cm)" type="number" step="0.1" min="30" max="250" value={f.height_cm} onChange={set('height_cm')} /><Input label="Weight (kg)" type="number" step="0.1" min="2" max="250" value={f.weight_kg} onChange={set('weight_kg')} /></div>
    <Input label="Note" value={f.notes} onChange={set('notes')} />
  </FormModal>;
}

function HealthForm({ studentId, h, onClose, onSaved }) {
  const [f, setF] = useState({ conditions: '', allergies: '', medications: '', vision: '', hearing: '', diet: '', nutrition_notes: '', doctor_name: '', doctor_phone: '', emergency_contact: '', emergency_phone: '', insurance_no: '', notes: '', ...Object.fromEntries(Object.entries(h || {}).map(([k, v]) => [k, v ?? ''])) });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return <FormModal title="Medical and nutrition details" size="wide" onClose={onClose} onSubmit={async () => { const body = Object.fromEntries(Object.entries(f).filter(([k]) => !['student_id', 'updated_by', 'updated_at'].includes(k))); await api.put(`/care/students/${studentId}/health`, { ...body, diet: body.diet || null }); onSaved(); }}>
    <div className="form-grid">
      <Textarea label="Medical conditions" value={f.conditions} onChange={set('conditions')} /><Textarea label="Allergies" value={f.allergies} onChange={set('allergies')} />
      <Input label="Regular medication" value={f.medications} onChange={set('medications')} /><Select label="Diet" value={f.diet} onChange={set('diet')} placeholder="Not set" options={DIET} />
      <Input label="Vision" value={f.vision} onChange={set('vision')} placeholder="e.g. wears glasses" /><Input label="Hearing" value={f.hearing} onChange={set('hearing')} />
      <Textarea full label="Nutrition notes" value={f.nutrition_notes} onChange={set('nutrition_notes')} />
      <Input label="Family doctor" value={f.doctor_name} onChange={set('doctor_name')} /><Input label="Doctor phone" value={f.doctor_phone} onChange={set('doctor_phone')} />
      <Input label="Emergency contact" value={f.emergency_contact} onChange={set('emergency_contact')} /><Input label="Emergency phone" value={f.emergency_phone} onChange={set('emergency_phone')} />
      <Input label="Insurance no." value={f.insurance_no} onChange={set('insurance_no')} /><Input label="Other notes" value={f.notes} onChange={set('notes')} />
    </div>
  </FormModal>;
}

/** One child's health record: details, growth chart and measurements, medical camp findings. */
export function StudentHealth({ studentId }) {
  const toast = useToast(); const { data, loading, error, reload } = useFetch(studentId ? `/care/students/${studentId}` : null, [studentId]); const [dlg, setDlg] = useState(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!data) return null;
  const { student, health: h, measurements, camps, latest, flags, can_edit: edit } = data; const asc = [...measurements].reverse();
  const hts = asc.filter((m) => m.height_cm).map((m) => ({ label: fdate(m.measured_on), value: m.height_cm })); const wts = asc.filter((m) => m.weight_kg).map((m) => ({ label: fdate(m.measured_on), value: m.weight_kg }));
  const rng = (a, pad) => { const v = a.map((x) => x.value); return [Math.floor(Math.min(...v) - pad), Math.ceil(Math.max(...v) + pad)]; };
  const del = async (m) => { try { await api.del(`/care/measurements/${m.id}`); reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      {flags.length > 0 && <Alert tone="warn"><b>Needs attention:</b> {flags.join(' · ')}</Alert>}
      <div className="grid g2" style={{ marginTop: 12, alignItems: 'start' }}>
        <Card title="Medical and nutrition" action={edit && <Button size="sm" icon={Stethoscope} onClick={() => setDlg('health')}>{h ? 'Edit' : 'Add details'}</Button>}>
          {!h ? <Empty title="No medical details yet" icon={HeartPulse} /> : <dl className="kv">
            <dt>Blood group</dt><dd>{student.blood_group || '-'}</dd><dt>Conditions</dt><dd>{h.conditions || 'None noted'}</dd><dt>Allergies</dt><dd>{h.allergies || 'None noted'}</dd><dt>Medication</dt><dd>{h.medications || '-'}</dd>
            <dt>Vision / hearing</dt><dd>{h.vision || '-'} / {h.hearing || '-'}</dd><dt>Diet</dt><dd>{DIET.find((d) => d.value === h.diet)?.label || '-'}</dd>{h.nutrition_notes && <><dt>Nutrition</dt><dd>{h.nutrition_notes}</dd></>}
            <dt>Doctor</dt><dd>{h.doctor_name || '-'} {h.doctor_phone && <a className="link" href={`tel:${h.doctor_phone}`}>{h.doctor_phone}</a>}</dd><dt>Emergency</dt><dd>{h.emergency_contact || '-'} {h.emergency_phone && <a className="link" href={`tel:${h.emergency_phone}`}>{h.emergency_phone}</a>}</dd>
            {h.insurance_no && <><dt>Insurance</dt><dd>{h.insurance_no}</dd></>}</dl>}
        </Card>
        <Card title="Height and weight" action={edit && <Button size="sm" icon={Ruler} onClick={() => setDlg('measure')}>Record</Button>}>
          <div className="row" style={{ marginBottom: 8 }}><Badge tone="info">Height {latest.height_cm ? `${latest.height_cm} cm` : '-'}</Badge><Badge tone="info">Weight {latest.weight_kg ? `${latest.weight_kg} kg` : '-'}</Badge>
            {measurements[0]?.bmi != null && <Badge tone={bmiTone(measurements[0].bmi)}>BMI {measurements[0].bmi}</Badge>}</div>
          {hts.length > 1 && <><div className="small muted">Height (cm)</div><LineChart data={hts} height={150} suffix=" cm" min={rng(hts, 3)[0]} max={rng(hts, 3)[1]} /></>}
          {wts.length > 1 && <><div className="small muted">Weight (kg)</div><LineChart data={wts} height={150} color="#10b981" suffix=" kg" min={rng(wts, 2)[0]} max={rng(wts, 2)[1]} /></>}
          {hts.length < 2 && wts.length < 2 && <p className="muted small">Two or more measurements will draw the growth chart.</p>}
        </Card>
      </div>
      <Card title="Measurements" pad={false}><Table rows={measurements} empty="No measurements yet" columns={[
        { title: 'Date', render: (m) => fdate(m.measured_on) }, { title: 'Height', align: 'right', render: (m) => (m.height_cm ? `${m.height_cm} cm` : '-') }, { title: 'Weight', align: 'right', render: (m) => (m.weight_kg ? `${m.weight_kg} kg` : '-') },
        { title: 'BMI', align: 'right', render: (m) => m.bmi ?? '-' }, { title: 'Note', render: (m) => m.notes || '' }, { title: '', render: (m) => edit && <Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete" onClick={() => del(m)} /> },
      ]} /></Card>
      <Card title="Medical camps" pad={false}><Table rows={camps} empty="Not examined in any camp yet" columns={[
        { title: 'Camp', render: (c) => <div><b>{c.camp_name}</b><div className="muted small">{fdate(c.camp_date)}{c.camp_doctor ? ` · ${c.camp_doctor}` : ''}</div></div> }, { title: 'Findings', render: (c) => c.findings || '-' }, { title: 'Advice', render: (c) => c.recommendation || '-' },
        { title: 'Follow-up', render: (c) => (c.follow_up ? <Badge tone="warn">{c.follow_up_date ? fdate(c.follow_up_date) : 'needed'}</Badge> : '-') },
      ]} /></Card>
      {dlg === 'health' && <HealthForm studentId={studentId} h={h} onClose={() => setDlg(null)} onSaved={() => { setDlg(null); toast('Saved'); reload(); }} />}
      {dlg === 'measure' && <MeasureForm studentId={studentId} onClose={() => setDlg(null)} onSaved={() => { setDlg(null); toast('Saved'); reload(); }} />}
    </>
  );
}

function Round({ classId, onClose, onSaved }) {
  const { data } = useFetch(`/care/classes/${classId}`); const [date, setDate] = useState(today()); const [vals, setVals] = useState({});
  const set = (id, k, v) => setVals((x) => ({ ...x, [id]: { ...x[id], [k]: v } }));
  return <FormModal title="Class measurement round" size="wide" submitLabel="Save measurements" onClose={onClose} onSubmit={async () => {
    const rows = Object.entries(vals).map(([student_id, v]) => ({ student_id: Number(student_id), height_cm: v.height_cm ?? '', weight_kg: v.weight_kg ?? '' })).filter((r) => r.height_cm !== '' || r.weight_kg !== '');
    if (!rows.length) throw new Error('Enter at least one height or weight'); const r = await api.post(`/care/classes/${classId}/measurements`, { measured_on: date, rows }); onSaved(r.saved);
  }}>
    <Input label="Measured on" type="date" max={today()} value={date} onChange={setDate} required style={{ maxWidth: 200 }} />
    {!data ? <Loading rows={3} /> : <div className="table-wrap" style={{ maxHeight: 360, overflow: 'auto' }}><table className="table"><thead><tr><th>Student</th><th>Last</th><th>Height (cm)</th><th>Weight (kg)</th></tr></thead><tbody>
      {data.rows.map((s) => <tr key={s.student_id}><td><b>{s.name}</b><div className="muted small">{s.admission_no}</div></td><td className="muted small">{s.height_cm ? `${s.height_cm} cm` : '-'} / {s.weight_kg ? `${s.weight_kg} kg` : '-'}</td>
        <td><input className="input" type="number" step="0.1" min="30" max="250" style={{ width: 100 }} aria-label={`Height of ${s.name}`} value={vals[s.student_id]?.height_cm ?? ''} onChange={(e) => set(s.student_id, 'height_cm', e.target.value)} /></td>
        <td><input className="input" type="number" step="0.1" min="2" max="250" style={{ width: 100 }} aria-label={`Weight of ${s.name}`} value={vals[s.student_id]?.weight_kg ?? ''} onChange={(e) => set(s.student_id, 'weight_kg', e.target.value)} /></td></tr>)}</tbody></table></div>}
  </FormModal>;
}

function CampRecordForm({ camp, onClose, onSaved }) {
  const [q, setQ] = useState(''); const found = useFetch(q.length > 1 ? `/students?limit=8&status=active&q=${encodeURIComponent(q)}` : null);
  const [f, setF] = useState({ student_id: '', findings: '', recommendation: '', follow_up: false, follow_up_date: '' }); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return <FormModal title={`Camp findings: ${camp.name}`} onClose={onClose} onSubmit={async () => { if (!f.student_id) throw new Error('Choose a student'); await api.post(`/care/camps/${camp.id}/records`, { ...f, student_id: Number(f.student_id), follow_up_date: f.follow_up ? f.follow_up_date || null : null }); onSaved(); }}>
    <Input label="Find student" placeholder="Name or admission number" value={q} onChange={setQ} />
    {found.data?.rows?.length > 0 && <div className="row">{found.data.rows.map((s) => <button type="button" key={s.id} className={`chip ${Number(f.student_id) === s.id ? 'on' : ''}`} onClick={() => set('student_id')(s.id)}>{s.name} <span className="muted">· {s.class_label || s.admission_no}</span></button>)}</div>}
    <Textarea label="Findings" value={f.findings} onChange={set('findings')} /><Textarea label="Recommendation" value={f.recommendation} onChange={set('recommendation')} />
    <label className="row small"><input type="checkbox" checked={f.follow_up} onChange={(e) => set('follow_up')(e.target.checked)} /> Follow-up needed (parents are notified)</label>
    {f.follow_up && <Input label="Follow-up by" type="date" value={f.follow_up_date} onChange={set('follow_up_date')} />}
  </FormModal>;
}

function Camps() {
  const toast = useToast(); const camps = useFetch('/care/camps'); const [open, setOpen] = useState(null); const [adding, setAdding] = useState(false); const [rec, setRec] = useState(false);
  const detail = useFetch(open ? `/care/camps/${open}` : null, [open]);
  const [f, setF] = useState({ name: '', camp_date: today(), organization: '', doctor_name: '', location: '', notes: '' }); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  if (open) return <>
    <div className="row" style={{ marginBottom: 12 }}><Button icon={ArrowLeft} onClick={() => setOpen(null)}>All camps</Button><b>{detail.data?.camp?.name}</b><span className="muted">{detail.data?.camp && fdate(detail.data.camp.camp_date)}</span><span className="grow" /><Button variant="primary" icon={Plus} onClick={() => setRec(true)}>Add findings</Button></div>
    <ErrorBox error={detail.error} retry={detail.reload} />
    <Card pad={false}><Table loading={detail.loading} rows={detail.data?.records} empty="No student examined yet" columns={[{ title: 'Student', render: (r) => <div><b>{r.student_name}</b><div className="muted small">{r.admission_no} · {r.class_label}</div></div> }, { title: 'Findings', render: (r) => r.findings || '-' }, { title: 'Advice', render: (r) => r.recommendation || '-' }, { title: 'Follow-up', render: (r) => (r.follow_up ? <Badge tone="warn">{r.follow_up_date ? fdate(r.follow_up_date) : 'needed'}</Badge> : '-') }]} /></Card>
    {rec && <CampRecordForm camp={detail.data.camp} onClose={() => setRec(false)} onSaved={() => { setRec(false); toast('Findings saved'); detail.reload(); camps.reload(); }} />}
  </>;
  return <>
    <div className="row" style={{ marginBottom: 12 }}><span className="muted small grow">Health check-ups and medical camps held at the school, with each child's findings.</span><Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>New camp</Button></div>
    <ErrorBox error={camps.error} retry={camps.reload} />
    <Card pad={false}><Table loading={camps.loading} rows={camps.data?.rows} empty="No medical camps recorded" onRowClick={(c) => setOpen(c.id)} columns={[{ title: 'Camp', render: (c) => <b>{c.name}</b> }, { title: 'Date', render: (c) => fdate(c.camp_date) }, { title: 'By', render: (c) => [c.organization, c.doctor_name].filter(Boolean).join(' · ') || '-' }, { title: 'Examined', align: 'right', render: (c) => c.records }, { title: 'Follow-ups', align: 'right', render: (c) => (c.follow_ups ? <Badge tone="warn">{c.follow_ups}</Badge> : 0) }]} /></Card>
    {adding && <FormModal title="New medical camp" onClose={() => setAdding(false)} onSubmit={async () => { const r = await api.post('/care/camps', f); setAdding(false); camps.reload(); setOpen(r.id); }}>
      <Input label="Camp name *" value={f.name} onChange={set('name')} required /><div className="form-grid"><Input label="Date *" type="date" value={f.camp_date} onChange={set('camp_date')} required /><Input label="Organised by" value={f.organization} onChange={set('organization')} />
        <Input label="Doctor" value={f.doctor_name} onChange={set('doctor_name')} /><Input label="Place" value={f.location} onChange={set('location')} /></div><Textarea label="Notes" value={f.notes} onChange={set('notes')} />
    </FormModal>}
  </>;
}

export default function Care() {
  const { user } = useAuth(); const family = ['parent', 'student'].includes(user.role); const { child } = useChild();
  const classes = useFetch(family ? null : '/classes?mine=1'); const [cid, setCid] = useLocalState('erp_care_class', ''); const [sid, setSid] = useState(null); const [tab, setTab] = usePageTab('care', 'students'); const [round, setRound] = useState(false);
  const toast = useToast(); const list = classes.data?.rows || [];
  useEffect(() => { if (list.length && !list.some((c) => String(c.id) === String(cid))) setCid(String(list[0].id)); }, [list, cid, setCid]);
  const roster = useFetch(!family && cid && tab === 'students' ? `/care/classes/${cid}` : null, [cid]);
  if (family) return <><PageHead title="Health & growth" sub={child?.name} />{child ? <StudentHealth studentId={child.id} /> : <Empty title="No child selected" />}</>;
  if (sid) return <><PageHead title="Health record" sub={roster.data?.rows.find((r) => r.student_id === sid)?.name}><Button icon={ArrowLeft} onClick={() => { setSid(null); roster.reload(); }}>Back to class</Button></PageHead><StudentHealth studentId={sid} /></>;
  return (
    <>
      <PageHead title="Health & growth" sub="Medical details, nutrition, height and weight tracking and medical camp records.">
        {tab === 'students' && <><Select value={cid} onChange={setCid} options={list.map((c) => ({ value: c.id, label: c.label }))} aria-label="Class" /><Button icon={Ruler} onClick={() => setRound(true)} disabled={!cid}>Measurement round</Button></>}
      </PageHead>
      <div style={{ marginBottom: 16 }}><Tabs value={tab} onChange={setTab} tabs={[{ id: 'students', label: 'Class health' }, { id: 'camps', label: 'Medical camps' }]} /></div>
      {tab === 'camps' ? <Camps /> : <>
        <ErrorBox error={roster.error} retry={roster.reload} />
        <Card pad={false}><Table loading={roster.loading} rows={roster.data?.rows} rowKey="student_id" empty="No students" onRowClick={(s) => setSid(s.student_id)} columns={[
          { title: 'Student', render: (s) => <div><b>{s.name}</b><div className="muted small">{s.admission_no}</div></div> }, { title: 'Blood', render: (s) => s.blood_group || '-' },
          { title: 'Height', align: 'right', render: (s) => (s.height_cm ? `${s.height_cm} cm` : '-') }, { title: 'Weight', align: 'right', render: (s) => (s.weight_kg ? `${s.weight_kg} kg` : '-') }, { title: 'BMI', align: 'right', render: (s) => (s.bmi ? <Badge tone={bmiTone(s.bmi)}>{s.bmi}</Badge> : '-') },
          { title: 'Allergies / conditions', render: (s) => [s.allergies, s.conditions].filter(Boolean).join(' · ') || <span className="muted">none noted</span> }, { title: 'Diet', render: (s) => (s.diet ? cap(s.diet) : '-') },
        ]} /></Card></>}
      {round && <Round classId={cid} onClose={() => setRound(false)} onSaved={(n) => { setRound(false); toast(`${n} measurements saved`); roster.reload(); }} />}
    </>
  );
}
