import { useState } from 'react';
import { Download, Plus, Trophy, UserPlus, Wand2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useChild } from '../lib/child.jsx';
import { useFetch, usePageTab } from '../lib/hooks.js';
import { cap, fdate, fdatetime, money, monthLabel, today } from '../lib/format.js';
import { Alert, Badge, Button, Card, Empty, ErrorBox, FormModal, Input, Modal, PageHead, Select, Stat, StatusBadge, Table, Tabs, useConfirm, useToast } from '../components/ui.jsx';
import { BrandHead, PrintModal } from '../components/brand.jsx';

const METHODS = ['cash', 'upi', 'card', 'netbanking', 'cheque'].map((m) => ({ value: m, label: m === 'upi' ? 'UPI' : cap(m) }));
const CATS = [{ value: 'sports', label: 'Sports' }, { value: 'arts', label: 'Arts' }, { value: 'other', label: 'Other' }];

function ActivityForm({ a, onClose, onSaved }) {
  const [f, setF] = useState({ name: a?.name || '', category: a?.category || 'sports', student_fee: a?.student_fee ?? '', outsider_fee: a?.outsider_fee ?? '', coach_name: a?.coach_name || '', schedule: a?.schedule || '', capacity: a?.capacity ?? '', status: a?.status || 'active' });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return <FormModal title={a ? `Edit ${a.name}` : 'New activity'} onClose={onClose} onSubmit={async () => { const b = { ...f, student_fee: Number(f.student_fee || 0), outsider_fee: Number(f.outsider_fee || 0), capacity: f.capacity === '' ? null : Number(f.capacity) }; if (a) await api.put(`/activities/${a.id}`, b); else await api.post('/activities', b); onSaved(); }}>
    <div className="form-grid"><Input label="Activity *" value={f.name} onChange={set('name')} required placeholder="Skating, Cricket, Karate" /><Select label="Category" value={f.category} onChange={set('category')} options={CATS} />
      <Input label="Monthly fee for our students" type="number" min="0" value={f.student_fee} onChange={set('student_fee')} /><Input label="Monthly fee for outsiders" type="number" min="0" value={f.outsider_fee} onChange={set('outsider_fee')} />
      <Input label="Coach" value={f.coach_name} onChange={set('coach_name')} /><Input label="Schedule" value={f.schedule} onChange={set('schedule')} placeholder="Mon, Wed 5 PM" /><Input label="Seats" type="number" min="1" value={f.capacity} onChange={set('capacity')} hint="Leave empty for no limit" />
      {a && <Select label="Status" value={f.status} onChange={set('status')} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />}</div>
  </FormModal>;
}

function Roster({ a, onClose, onChanged }) {
  const toast = useToast(); const [ask, node] = useConfirm(); const { data, loading, reload } = useFetch(`/activities/${a.id}/roster`);
  const [outsider, setOutsider] = useState(false); const [q, setQ] = useState(''); const found = useFetch(!outsider && q.length > 1 ? `/students?limit=8&status=active&q=${encodeURIComponent(q)}` : null);
  const [f, setF] = useState({ student_id: '', participant_name: '', participant_mobile: '', monthly_fee: '' }); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const add = async () => {
    const body = outsider ? { is_outsider: true, participant_name: f.participant_name, participant_mobile: f.participant_mobile || undefined } : { student_id: Number(f.student_id) };
    if (!outsider && !f.student_id) { toast('Choose a student', 'bad'); return; }
    try { await api.post(`/activities/${a.id}/enroll`, { ...body, monthly_fee: f.monthly_fee === '' ? undefined : Number(f.monthly_fee) }); toast('Added'); setF({ student_id: '', participant_name: '', participant_mobile: '', monthly_fee: '' }); setQ(''); reload(); onChanged(); } catch (e) { toast(e.message, 'bad'); }
  };
  const leave = async (e) => { if (!(await ask({ title: `Remove ${e.name}?`, message: 'No more monthly dues are created. Dues already raised stay.', confirm: 'Remove', danger: true }))) return; try { await api.post(`/activities/enrollments/${e.id}/leave`, {}); reload(); onChanged(); } catch (x) { toast(x.message, 'bad'); } };
  return (
    <Modal title={`${a.name}: members`} size="wide" onClose={onClose}>
      <div className="card card-pad stack" style={{ marginBottom: 14 }}>
        <div className="row"><b>Add a member</b><label className="row small"><input type="radio" checked={!outsider} onChange={() => setOutsider(false)} /> Our student</label><label className="row small"><input type="radio" checked={outsider} onChange={() => setOutsider(true)} /> Outsider</label></div>
        {!outsider ? <><Input placeholder="Search student name or admission number" value={q} onChange={setQ} />{found.data?.rows?.length > 0 && <div className="row">{found.data.rows.map((s) => <button type="button" key={s.id} className={`chip ${Number(f.student_id) === s.id ? 'on' : ''}`} onClick={() => set('student_id')(s.id)}>{s.name} <span className="muted">· {s.class_label || s.admission_no}</span></button>)}</div>}</>
          : <div className="form-grid"><Input label="Name" value={f.participant_name} onChange={set('participant_name')} /><Input label="Mobile" value={f.participant_mobile} onChange={set('participant_mobile')} /></div>}
        <div className="row" style={{ alignItems: 'flex-end' }}><Input label={`Monthly fee (default ${money(outsider ? a.outsider_fee : a.student_fee)})`} type="number" min="0" value={f.monthly_fee} onChange={set('monthly_fee')} style={{ width: 200 }} /><Button variant="primary" icon={UserPlus} onClick={add}>Add</Button></div>
      </div>
      <Table loading={loading} rows={data?.rows} empty="No members yet" columns={[{ title: 'Member', render: (m) => <div><b>{m.name}</b><div className="muted small">{m.is_outsider ? `Outsider${m.mobile ? ` · ${m.mobile}` : ''}` : `${m.admission_no} · ${m.class_label || '-'}`}</div></div> }, { title: 'Monthly fee', align: 'right', render: (m) => money(m.monthly_fee) },
        { title: 'Joined', render: (m) => fdate(m.joined_on) }, { title: 'Status', render: (m) => <Badge tone={m.status === 'active' ? 'ok' : 'gray'}>{m.status}</Badge> }, { title: '', render: (m) => m.status === 'active' && <Button size="sm" variant="ghost" onClick={() => leave(m)}>Remove</Button> }]} />{node}
    </Modal>
  );
}

function ActivityReceipt({ id, onClose }) {
  const { data } = useFetch(`/activities/receipt/${id}`); const p = data?.payment;
  return <PrintModal title="Activity fee receipt" size="" onClose={onClose}>{p && <>
    <BrandHead brand={data.brand} title="FEE RECEIPT" sub="Activities" />
    <dl className="kv"><dt>Receipt no.</dt><dd><b>{p.receipt_no}</b></dd><dt>Date</dt><dd>{fdatetime(p.paid_at)}</dd><dt>Participant</dt><dd>{p.participant_name}{p.participant_mobile ? ` · ${p.participant_mobile}` : ''}</dd><dt>Activity</dt><dd>{p.activity} · {monthLabel(p.month)}</dd><dt>Mode</dt><dd style={{ textTransform: 'capitalize' }}>{p.method}{p.reference ? ` · Ref ${p.reference}` : ''}</dd>{p.collected_by_name && <><dt>Received by</dt><dd>{p.collected_by_name}</dd></>}</dl>
    <hr className="sep" /><div className="row between"><span>Amount paid</span><b style={{ fontSize: 24 }}>{money(p.amount)}</b></div><div className="small">{data.amount_in_words}</div><div className="row between muted small" style={{ marginTop: 8 }}><span>Balance after this payment</span><span>{money(data.balance)}</span></div>
    <div className="sign-row"><span>Participant</span><span>Cashier / Seal</span></div></>}</PrintModal>;
}

function Dues({ activities }) {
  const toast = useToast(); const [ask, node] = useConfirm(); const [month, setMonth] = useState(today().slice(0, 7)); const [aid, setAid] = useState(''); const [who, setWho] = useState(''); const [status, setStatus] = useState('pending');
  const url = `/activities/dues?month=${month}${aid ? `&activity_id=${aid}` : ''}${who ? `&outsider=${who}` : ''}${status ? `&status=${status}` : ''}`; const { data, loading, error, reload } = useFetch(url);
  const [pay, setPay] = useState(null); const [rc, setRc] = useState(null); const { user } = useAuth();
  const gen = async () => { try { const r = await api.post('/activities/dues/generate', { month }); toast(`${monthLabel(month)}: ${r.dues} dues created, ${r.invoices} billed as fee invoices`); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const waive = async (d) => { if (!(await ask({ title: 'Waive this due?', message: `${d.name}: ${d.activity} ${monthLabel(d.month)} (${money(d.amount)})`, confirm: 'Waive', danger: true }))) return; try { await api.post(`/activities/dues/${d.id}/waive`, {}); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const t = data?.totals || {};
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}><Input label="Month" type="month" value={month} onChange={setMonth} /><Select label="Activity" value={aid} onChange={setAid} placeholder="All" options={activities.map((a) => ({ value: a.id, label: a.name }))} />
        <Select label="Who" value={who} onChange={setWho} placeholder="Students and outsiders" options={[{ value: '0', label: 'Our students' }, { value: '1', label: 'Outsiders' }]} /><Select label="Status" value={status} onChange={setStatus} placeholder="All" options={[{ value: 'pending', label: 'Not fully paid' }, { value: 'paid', label: 'Paid' }, { value: 'waived', label: 'Waived' }]} />
        <span className="grow" /><Button icon={Wand2} onClick={gen}>Create dues for {monthLabel(month)}</Button><Button icon={Download} onClick={() => api.download(`${url}&format=csv`, 'activity-dues.csv').catch((e) => toast(e.message, 'bad'))}>CSV</Button></div>
      <Alert>Fees of our own students are billed as normal fee invoices and collected from <b>Fees</b>. Outsiders pay here and get an activity receipt. Dues are also created automatically on the 1st of each month.</Alert>
      <div className="grid g3" style={{ margin: '12px 0' }}><Stat label="Billed" value={money(t.amount)} /><Stat label="Collected" value={money(t.paid)} tone="ok" /><Stat label="Balance" value={money(t.balance)} tone="warn" /></div>
      <ErrorBox error={error} retry={reload} />
      <Card pad={false}><Table loading={loading} rows={data?.rows} empty="No dues for these filters" columns={[{ title: 'Member', render: (d) => <div><b>{d.name}</b><div className="muted small">{d.is_outsider ? `Outsider${d.mobile ? ` · ${d.mobile}` : ''}` : d.admission_no}</div></div> }, { title: 'Activity', render: (d) => d.activity }, { title: 'Month', render: (d) => monthLabel(d.month) },
        { title: 'Amount', align: 'right', render: (d) => money(d.amount) }, { title: 'Paid', align: 'right', render: (d) => money(d.paid) }, { title: 'Billed as', render: (d) => (d.invoice_no ? <span className="mono">{d.invoice_no}</span> : <span className="muted">activity due</span>) }, { title: 'Status', render: (d) => <StatusBadge status={d.status} /> },
        { title: '', render: (d) => d.is_outsider && d.status !== 'waived' && d.balance > 0.005 ? <div className="row end" style={{ flexWrap: 'nowrap' }}><Button size="sm" variant="primary" onClick={() => setPay({ ...d, amt: d.balance, method: 'cash', reference: '' })}>Collect</Button>{user.role === 'admin' && d.paid === 0 && <Button size="sm" variant="ghost" onClick={() => waive(d)}>Waive</Button>}</div> : null }]} /></Card>
      {pay && <FormModal title={`Collect: ${pay.name}`} size="narrow" submitLabel="Record payment" onClose={() => setPay(null)} onSubmit={async () => { const r = await api.post(`/activities/dues/${pay.id}/pay`, { amount: Number(pay.amt), method: pay.method, reference: pay.reference || undefined }); setPay(null); toast(`Receipt ${r.payment.receipt_no}`); setRc(r.payment.id); reload(); }}>
        <p style={{ margin: 0 }}>{pay.activity} · {monthLabel(pay.month)} · balance <b>{money(pay.balance)}</b></p>
        <Input label="Amount" type="number" min="1" max={pay.balance} step="0.01" value={pay.amt} onChange={(v) => setPay((p) => ({ ...p, amt: v }))} required /><Select label="Mode" value={pay.method} onChange={(v) => setPay((p) => ({ ...p, method: v }))} options={METHODS} /><Input label="Reference" value={pay.reference} onChange={(v) => setPay((p) => ({ ...p, reference: v }))} /></FormModal>}
      {rc && <ActivityReceipt id={rc} onClose={() => setRc(null)} />}{node}
    </>
  );
}

function Staff() {
  const { user } = useAuth(); const admin = user.role === 'admin'; const [tab, setTab] = usePageTab('activities', 'list'); const { data, loading, error, reload } = useFetch('/activities'); const [edit, setEdit] = useState(null); const [roster, setRoster] = useState(null);
  const rows = data?.rows || []; const monthly = rows.reduce((a, b) => a + (b.status === 'active' ? b.monthly_expected : 0), 0);
  return (
    <>
      <PageHead title="Activities & clubs" sub="Skating, cricket and more, with separate fees for outside participants.">{admin && tab === 'list' && <Button variant="primary" icon={Plus} onClick={() => setEdit({})}>New activity</Button>}</PageHead>
      {['admin', 'finance'].includes(user.role) && <div style={{ marginBottom: 16 }}><Tabs value={tab} onChange={setTab} tabs={[{ id: 'list', label: 'Activities' }, { id: 'dues', label: 'Fees & dues' }]} /></div>}
      {tab === 'dues' && ['admin', 'finance'].includes(user.role) ? <Dues activities={rows} /> : <>
        <ErrorBox error={error} retry={reload} />
        {rows.length > 0 && <div className="grid g3" style={{ marginBottom: 14 }}><Stat icon={Trophy} label="Activities" value={rows.filter((r) => r.status === 'active').length} /><Stat label="Members" value={rows.reduce((a, b) => a + b.students + b.outsiders, 0)} sub={`${rows.reduce((a, b) => a + b.outsiders, 0)} outsiders`} /><Stat label="Expected every month" value={money(monthly)} /></div>}
        {!loading && !rows.length && <Empty title="No activities yet" icon={Trophy}>{admin ? 'Add the first activity with the button above.' : 'The school has not set up activities yet.'}</Empty>}
        <div className="grid g3">{rows.map((a) => <Card key={a.id} title={a.name} action={<Badge tone={a.status === 'active' ? 'ok' : 'gray'}>{cap(a.category)}{a.status !== 'active' ? ' · inactive' : ''}</Badge>}>
          <dl className="kv"><dt>Our students</dt><dd>{money(a.student_fee)} / month</dd><dt>Outsiders</dt><dd>{money(a.outsider_fee)} / month</dd>{a.coach_name && <><dt>Coach</dt><dd>{a.coach_name}</dd></>}{a.schedule && <><dt>When</dt><dd>{a.schedule}</dd></>}<dt>Members</dt><dd>{a.students} students, {a.outsiders} outsiders{a.capacity ? ` of ${a.capacity} seats` : ''}</dd></dl>
          <div className="row" style={{ marginTop: 8 }}><Button size="sm" icon={UserPlus} onClick={() => setRoster(a)}>Members</Button>{admin && <Button size="sm" variant="ghost" onClick={() => setEdit(a)}>Edit</Button>}</div></Card>)}</div></>}
      {edit && <ActivityForm a={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}{roster && <Roster a={roster} onClose={() => setRoster(null)} onChanged={reload} />}
    </>
  );
}

function Family() {
  const { child } = useChild(); const { data, loading, error, reload } = useFetch(child ? `/activities/student/${child.id}` : null, [child?.id]);
  if (!child) return <Empty title="No child selected" />;
  return <><PageHead title="Activities & clubs" sub={child.name} /><ErrorBox error={error} retry={reload} />
    <Card pad={false}><Table loading={loading} rows={data?.rows} empty="Not enrolled in any activity" columns={[{ title: 'Activity', render: (e) => <b>{e.activity}</b> }, { title: 'Schedule', render: (e) => e.schedule || '-' }, { title: 'Monthly fee', align: 'right', render: (e) => money(e.monthly_fee) }, { title: 'Joined', render: (e) => fdate(e.joined_on) }, { title: 'Status', render: (e) => <Badge tone={e.status === 'active' ? 'ok' : 'gray'}>{e.status}</Badge> }]} /></Card>
    <p className="muted small">The monthly activity fee is added to the fee invoices of your child.</p></>;
}

export default function Activities() { const { user } = useAuth(); return ['parent', 'student'].includes(user.role) ? <Family /> : <Staff />; }
