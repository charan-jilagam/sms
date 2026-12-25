import { useMemo, useState } from 'react';
import { BellRing, Download, Percent, Plus, Receipt as ReceiptIcon, Trash2, Wand2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, usePageTab } from '../lib/hooks.js';
import { addDays, cap, fdate, fdatetime, money, today } from '../lib/format.js';
import { Alert, Badge, Button, Card, ErrorBox, FormModal, Input, PageHead, SearchBox, Select, Stat, StatusBadge, Table, Tabs, Textarea, useConfirm, useToast } from '../components/ui.jsx';
import { Receipt } from './Fees.jsx';

const FREQ = [{ value: 'once', label: 'One time' }, { value: 'monthly', label: 'Monthly' }, { value: 'termly', label: 'Term-wise (every 3 months)' }];
const classLabel = (c) => c.label || `${c.name}${c.section ? `-${c.section}` : ''}`;

/** Reminder dialog, shared by the school office and the class teacher. */
function RemindModal({ target, onClose, onDone }) {
  const [msg, setMsg] = useState(''); const [upcoming, setUpcoming] = useState(false); const [force, setForce] = useState(false);
  return (
    <FormModal title={`Remind parents${target.name ? `: ${target.name}` : ''}`} submitLabel="Send reminder" onClose={onClose}
      onSubmit={async () => { const r = await api.post('/fees/remind', { ...target.body, message: msg || undefined, include_upcoming: upcoming, force }); onDone(r); }}>
      <p style={{ margin: 0 }}>{target.what}. Parents get an app notification, plus an SMS and e-mail when those are set up.</p>
      <Textarea label="Message (optional)" hint="Leave empty to send the standard message with the amount and the oldest due date" value={msg} onChange={setMsg} maxLength={300} />
      <label className="row small"><input type="checkbox" checked={upcoming} onChange={(e) => setUpcoming(e.target.checked)} /> Include fees that are not overdue yet</label>
      <label className="row small"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Send again even if reminded in the last 6 hours</label>
    </FormModal>
  );
}

function Dues({ isTeacher }) {
  const toast = useToast(); const [q, setQ] = useState(''); const [cls, setCls] = useState(''); const [only, setOnly] = useState('outstanding'); const [rem, setRem] = useState(null); const [sel, setSel] = useState([]);
  const classes = useFetch('/classes?mine=1');
  const url = `/fees/dues?only=${only}${cls ? `&class_id=${cls}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  const { data, loading, error, reload } = useFetch(url);
  const rows = data?.rows || []; const t = data?.totals || {};
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const done = (r) => { setRem(null); setSel([]); toast(r.sent ? `Reminder sent to ${r.sent} ${r.sent === 1 ? 'family' : 'families'}` : (r.results?.[0]?.reason || 'Nothing to send'), r.sent ? 'ok' : 'bad'); reload(); };
  return (
    <>
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <Stat label="Billed" value={money(t.billed)} /><Stat label="Collected" value={money(t.paid)} tone="ok" />
        <Stat label="Outstanding" value={money(t.outstanding)} sub={`${t.students_with_dues || 0} students`} tone="warn" /><Stat label="Overdue" value={money(t.overdue)} sub={`${t.students_overdue || 0} students`} tone="bad" />
      </div>
      <div className="row" style={{ marginBottom: 12 }}>
        <SearchBox value={q} onChange={setQ} placeholder="Search name, admission no. or mobile" />
        <Select value={cls} onChange={setCls} placeholder="All classes" options={(classes.data?.rows || []).map((c) => ({ value: c.id, label: classLabel(c) }))} />
        <Select value={only} onChange={setOnly} options={[{ value: 'outstanding', label: 'With outstanding fees' }, { value: 'overdue', label: 'Overdue only' }, { value: '', label: 'Everyone' }]} />
        <span className="grow" />
        <Button icon={Download} onClick={() => api.download(`${url}&format=csv`, 'fee-dues.csv').catch((e) => toast(e.message, 'bad'))}>CSV</Button>
        {sel.length > 0 && <Button variant="primary" icon={BellRing} onClick={() => setRem({ name: `${sel.length} selected`, what: `A reminder goes to the parents of ${sel.length} selected students`, body: { student_ids: sel } })}>Remind selected ({sel.length})</Button>}
        {!isTeacher && <Button icon={BellRing} onClick={() => setRem({ name: 'all overdue', what: 'A reminder goes to the parents of every student with overdue fees in the branch you are viewing', body: { all: true } })}>Remind all overdue</Button>}
        {isTeacher && cls && <Button icon={BellRing} onClick={() => setRem({ name: 'whole class', what: 'A reminder goes to the parents of every student of this class who has fees due', body: { class_id: Number(cls) } })}>Remind class</Button>}
      </div>
      <ErrorBox error={error} retry={reload} />
      {data?.truncated && <Alert tone="info">Showing the {data.limit} students with the highest dues, out of {data.total_rows}. Pick a class or search to narrow the list; the totals above and the CSV cover everyone.</Alert>}
      <Card pad={false}>
        <Table loading={loading} rows={rows} rowKey="student_id" empty="No dues. Everyone is up to date." columns={[
          { title: '', render: (r) => <input type="checkbox" aria-label={`Select ${r.name}`} checked={sel.includes(r.student_id)} onChange={() => toggle(r.student_id)} /> },
          { title: 'Student', render: (r) => <div><b>{r.name}</b><div className="muted small">{r.admission_no} · {r.class_label || '-'}</div></div> },
          { title: 'Billed', align: 'right', render: (r) => money(r.billed) }, { title: 'Paid', align: 'right', render: (r) => money(r.paid) },
          { title: 'Outstanding', align: 'right', render: (r) => <b>{money(r.outstanding)}</b> },
          { title: 'Overdue', align: 'right', render: (r) => (r.overdue > 0 ? <span style={{ color: 'var(--bad)' }}>{money(r.overdue)}</span> : '-') },
          { title: 'Oldest due', render: (r) => (r.oldest_due ? fdate(r.oldest_due) : '-') },
          { title: 'Last reminder', render: (r) => (r.last_reminder ? fdatetime(r.last_reminder) : <span className="muted">never</span>) },
          { title: '', render: (r) => r.outstanding > 0 && <Button size="sm" icon={BellRing} onClick={() => setRem({ name: r.name, what: `A reminder for ${money(r.outstanding)} goes to the parents of ${r.name}`, body: { student_id: r.student_id } })}>Remind</Button> },
        ]} />
      </Card>
      {rem && <RemindModal target={rem} onClose={() => setRem(null)} onDone={done} />}
    </>
  );
}

function Plans() {
  const toast = useToast(); const [ask, node] = useConfirm(); const classes = useFetch('/classes'); const { data, loading, error, reload } = useFetch('/fees/structures');
  const [adding, setAdding] = useState(false);
  const blank = { name: 'Tuition fee', frequency: 'monthly', periods: 12, amount: '', due_date: today(), term: '', late_fee_percent: '', class_ids: [] };
  const [f, setF] = useState(blank); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const cls = classes.data?.rows || [];
  const pick = (id) => setF((x) => ({ ...x, class_ids: x.class_ids.includes(id) ? x.class_ids.filter((c) => c !== id) : [...x.class_ids, id] }));
  const preset = (names, freq, periods, label) => () => setF((x) => ({ ...x, frequency: freq, periods, name: label, class_ids: cls.filter((c) => names.includes(String(c.name).toLowerCase())).map((c) => c.id) }));
  const save = async () => {
    if (!f.class_ids.length) throw new Error('Choose at least one class');
    const r = await api.post('/fees/structures/bulk', { ...f, class_ids: f.class_ids, periods: f.frequency === 'once' ? 1 : Number(f.periods), amount: Number(f.amount), late_fee_percent: f.late_fee_percent === '' ? null : Number(f.late_fee_percent) });
    setAdding(false); setF(blank); toast(`Fee plan added to ${r.created} ${r.created === 1 ? 'class' : 'classes'}`); reload();
  };
  const generate = async (s) => {
    if (!(await ask({ title: `Create invoices for ${s.class_label}?`, message: `${s.name}: ${s.frequency === 'once' ? 'one invoice' : `${s.periods} ${s.frequency === 'monthly' ? 'monthly' : 'termly'} instalments`} per active student. Running it again never creates duplicates, and concessions are applied.`, confirm: 'Create invoices' }))) return;
    try { const r = await api.post(`/fees/structures/${s.id}/generate`, {}); toast(`${r.created} invoices created for ${r.students} students`); reload(); } catch (e) { toast(e.message, 'bad'); }
  };
  const remove = async (s) => { if (!(await ask({ title: 'Delete this fee plan?', message: `${s.name} for ${s.class_label}`, confirm: 'Delete', danger: true }))) return; try { await api.del(`/fees/structures/${s.id}`); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const toggle = async (s) => { try { await api.put(`/fees/structures/${s.id}`, { active: s.active ? 0 : 1 }); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const per = useMemo(() => (f.frequency === 'monthly' ? 'month' : f.frequency === 'termly' ? 'term' : ''), [f.frequency]);
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}><span className="muted small grow">Nursery, LKG and UKG usually pay monthly; classes 1 to 6 pay term-wise (every 3 months). One plan can cover many classes.</span><Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>New fee plan</Button></div>
      <ErrorBox error={error} retry={reload} />
      <Card pad={false}><Table loading={loading} rows={data?.rows} empty="No fee plans yet" columns={[
        { title: 'Class', render: (s) => <b>{s.class_label}</b> }, { title: 'Fee', render: (s) => <div>{s.name}{s.term ? <span className="muted"> · {s.term}</span> : null}</div> },
        { title: 'Pays', render: (s) => (s.frequency === 'once' ? 'One time' : `${cap(s.frequency)} × ${s.periods}`) },
        { title: 'Per instalment', align: 'right', render: (s) => money(s.amount) }, { title: 'First due', render: (s) => fdate(s.due_date) },
        { title: 'Invoices', align: 'right', render: (s) => s.invoices }, { title: 'Status', render: (s) => <Badge tone={s.active ? 'ok' : 'gray'}>{s.active ? 'active' : 'inactive'}</Badge> },
        { title: '', render: (s) => <div className="row end" style={{ flexWrap: 'nowrap' }}>{s.active ? <Button size="sm" icon={Wand2} onClick={() => generate(s)}>Create invoices</Button> : null}<Button size="sm" variant="ghost" onClick={() => toggle(s)}>{s.active ? 'Deactivate' : 'Activate'}</Button>{!s.invoices && <Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete" onClick={() => remove(s)} />}</div> },
      ]} /></Card>
      {adding && <FormModal title="New fee plan" size="wide" submitLabel="Add plan" onClose={() => setAdding(false)} onSubmit={save}>
        <div className="row small"><span className="muted">Quick start:</span>
          <button type="button" className="chip" onClick={preset(['nursery', 'lkg', 'ukg'], 'monthly', 12, 'Tuition fee')}>Nursery / LKG / UKG monthly</button>
          <button type="button" className="chip" onClick={preset(['1', '2', '3', '4', '5', '6', '1st', '2nd', '3rd', '4th', '5th', '6th'], 'termly', 4, 'Tuition fee')}>Classes 1 to 6 term-wise</button></div>
        <div className="form-grid">
          <Input label="Fee name" value={f.name} onChange={set('name')} required /><Select label="Pays" value={f.frequency} onChange={(v) => setF((x) => ({ ...x, frequency: v, periods: v === 'termly' ? 4 : 12 }))} options={FREQ} />
          <Input label={`Amount${per ? ` per ${per}` : ''}`} type="number" min="0" step="0.01" value={f.amount} onChange={set('amount')} required />
          {f.frequency !== 'once' && <Input label={`Number of ${per}s`} type="number" min="1" max="12" value={f.periods} onChange={set('periods')} hint={f.frequency === 'termly' ? '4 terms of 3 months = a year' : '12 months = a year'} />}
          <Input label="First due date" type="date" value={f.due_date} onChange={set('due_date')} required /><Input label="Late fee %" type="number" min="0" max="100" value={f.late_fee_percent} onChange={set('late_fee_percent')} />
        </div>
        <div><div className="small bold" style={{ marginBottom: 6 }}>Classes ({f.class_ids.length} chosen)</div><div className="row">{cls.map((c) => <button type="button" key={c.id} className={`chip ${f.class_ids.includes(c.id) ? 'on' : ''}`} onClick={() => pick(c.id)}>{classLabel(c)}</button>)}</div></div>
      </FormModal>}
      {node}
    </>
  );
}

function Concessions() {
  const toast = useToast(); const [ask, node] = useConfirm(); const { data, loading, error, reload } = useFetch('/fees/concessions?active=1'); const [adding, setAdding] = useState(false);
  const [q, setQ] = useState(''); const found = useFetch(adding && q.length > 1 ? `/students?limit=8&status=active&q=${encodeURIComponent(q)}` : null);
  const blank = { student_id: '', kind: 'percent', value: '', fee_head: '', reason: '', valid_from: '', valid_to: '' }; const [f, setF] = useState(blank); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    if (!f.student_id) throw new Error('Choose a student');
    const r = await api.post('/fees/concessions', { ...f, student_id: Number(f.student_id), value: Number(f.value), fee_head: f.fee_head || null, valid_from: f.valid_from || null, valid_to: f.valid_to || null });
    setAdding(false); setF(blank); setQ(''); toast(`Concession saved. ${r.invoices_updated} invoices updated`); reload();
  };
  const stop = async (c) => { if (!(await ask({ title: 'End this concession?', message: 'Unpaid invoices go back to their full amount. Payments already made stay as they are.', confirm: 'End concession', danger: true }))) return; try { await api.del(`/fees/concessions/${c.id}`); reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}><span className="muted small grow">Scholarships, sibling or staff-ward discounts. They are applied to the student's unpaid invoices automatically, including new ones.</span><Button variant="primary" icon={Percent} onClick={() => setAdding(true)}>Add concession</Button></div>
      <ErrorBox error={error} retry={reload} />
      <Card pad={false}><Table loading={loading} rows={data?.rows} empty="No active concessions" columns={[
        { title: 'Student', render: (c) => <div><b>{c.student_name}</b><div className="muted small">{c.admission_no} · {c.class_label || '-'}</div></div> },
        { title: 'Concession', render: (c) => (c.kind === 'percent' ? `${c.value}%` : money(c.value)) }, { title: 'Applies to', render: (c) => c.fee_head || 'All fees' }, { title: 'Reason', render: (c) => c.reason },
        { title: 'Valid', render: (c) => (c.valid_from || c.valid_to ? `${c.valid_from ? fdate(c.valid_from) : 'start'} to ${c.valid_to ? fdate(c.valid_to) : 'open'}` : 'Always') },
        { title: '', render: (c) => <Button size="sm" variant="ghost" icon={Trash2} aria-label="End concession" onClick={() => stop(c)} /> },
      ]} /></Card>
      {adding && <FormModal title="Add a concession" onClose={() => setAdding(false)} onSubmit={save}>
        <Input label="Find student" placeholder="Type a name or admission number" value={q} onChange={setQ} />
        {found.data?.rows?.length > 0 && <div className="row">{found.data.rows.map((s) => <button type="button" key={s.id} className={`chip ${Number(f.student_id) === s.id ? 'on' : ''}`} onClick={() => set('student_id')(s.id)}>{s.name} <span className="muted">· {s.class_label || s.admission_no}</span></button>)}</div>}
        <div className="form-grid">
          <Select label="Type" value={f.kind} onChange={set('kind')} options={[{ value: 'percent', label: 'Percent of the fee' }, { value: 'flat', label: 'Flat amount per invoice' }]} />
          <Input label={f.kind === 'percent' ? 'Percent' : 'Amount'} type="number" min="0.01" step="0.01" value={f.value} onChange={set('value')} required />
          <Input label="Only for fee (optional)" hint="Exact fee name, for example Tuition fee" value={f.fee_head} onChange={set('fee_head')} /><Input label="Reason" value={f.reason} onChange={set('reason')} required />
          <Input label="Valid from" type="date" value={f.valid_from} onChange={set('valid_from')} /><Input label="Valid to" type="date" value={f.valid_to} onChange={set('valid_to')} />
        </div>
      </FormModal>}
      {node}
    </>
  );
}

function Reminders() {
  const { data, loading, error, reload } = useFetch('/fees/reminders');
  return <><ErrorBox error={error} retry={reload} /><Card pad={false}><Table loading={loading} rows={data?.rows} empty="No reminders sent yet" columns={[
    { title: 'When', render: (r) => fdatetime(r.created_at) }, { title: 'Student', render: (r) => <div><b>{r.student_name}</b><div className="muted small">{r.admission_no}</div></div> },
    { title: 'Balance', align: 'right', render: (r) => money(r.balance) }, { title: 'Sent by', render: (r) => <>{r.sent_by_name} <span className="muted small">({r.sent_role === 'teacher' ? 'class teacher' : r.sent_role})</span></> },
    { title: 'Message', render: (r) => <span className="small">{r.message}</span> }, { title: 'Reached', align: 'right', render: (r) => r.recipients },
  ]} /></Card></>;
}

function Transactions() {
  const toast = useToast(); const [status, setStatus] = useState(''); const [source, setSource] = useState(''); const [from, setFrom] = useState(addDays(today(), -30)); const [to, setTo] = useState(today()); const [rc, setRc] = useState(null);
  const url = `/fees/transactions?from=${from}&to=${to}${status ? `&status=${status}` : ''}${source ? `&source=${source}` : ''}`;
  const { data, loading, error, reload } = useFetch(url);
  const rows = data?.rows || []; const total = rows.filter((r) => r.status === 'success').reduce((a, b) => a + b.amount, 0);
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <Input label="From" type="date" value={from} onChange={setFrom} /><Input label="To" type="date" value={to} onChange={setTo} />
        <Select label="Status" value={status} onChange={setStatus} placeholder="Any" options={[{ value: 'success', label: 'Successful' }, { value: 'pending', label: 'Pending' }, { value: 'failed', label: 'Failed' }, { value: 'refunded', label: 'Refunded' }]} />
        <Select label="Mode" value={source} onChange={setSource} placeholder="Online and offline" options={[{ value: 'counter', label: 'Offline (counter)' }, { value: 'portal', label: 'Online (portal)' }]} />
        <span className="grow" /><Alert>Successful in this list: <b>{money(total)}</b></Alert>
        <Button icon={Download} onClick={() => api.download(`${url}&format=csv`, 'transactions.csv').catch((e) => toast(e.message, 'bad'))}>CSV</Button>
      </div>
      <ErrorBox error={error} retry={reload} />
      <Card pad={false}><Table loading={loading} rows={rows} rowKey="ref" empty="No transactions in this period" columns={[
        { title: 'Date', render: (r) => fdatetime(r.at) }, { title: 'Reference', render: (r) => <span className="mono">{r.ref}</span> },
        { title: 'Student', render: (r) => <div><b>{r.student_name}</b><div className="muted small">{r.admission_no} · {r.invoice_no}</div></div> },
        { title: 'Mode', render: (r) => <>{r.source === 'portal' ? 'Online' : 'Offline'} · {cap(r.method)}</> }, { title: 'Amount', align: 'right', render: (r) => money(r.amount) },
        { title: 'Status', render: (r) => <StatusBadge status={r.status} /> }, { title: '', render: (r) => r.payment_id && <Button size="sm" variant="ghost" icon={ReceiptIcon} onClick={() => setRc(r.payment_id)}>Receipt</Button> },
      ]} /></Card>
      {rc && <Receipt id={rc} onClose={() => setRc(null)} />}
    </>
  );
}

/** One place for the school office and class teachers: who owes what, fee plans, concessions, reminders, transactions. */
export default function FeeDesk() {
  const { user } = useAuth(); const isTeacher = user.role === 'teacher';
  const [tab, setTab] = usePageTab('feedesk', 'dues');
  const tabs = isTeacher ? [{ id: 'dues', label: 'Class dues' }, { id: 'reminders', label: 'Reminders sent' }]
    : [{ id: 'dues', label: 'Dues' }, { id: 'plans', label: 'Fee plans' }, { id: 'concessions', label: 'Concessions' }, { id: 'transactions', label: 'Transactions' }, { id: 'reminders', label: 'Reminders sent' }];
  const cur = tabs.some((t) => t.id === tab) ? tab : 'dues';
  return (
    <>
      <PageHead title={isTeacher ? 'Class fee dues' : 'Dues, plans & reminders'} sub={isTeacher ? 'Students of your class who owe fees. Remind their parents with one tap.' : 'Student-wise dues, fee plans, concessions, transactions and parent reminders.'} />
      <div style={{ marginBottom: 16 }}><Tabs tabs={tabs} value={cur} onChange={setTab} /></div>
      {cur === 'dues' && <Dues isTeacher={isTeacher} />}{cur === 'plans' && <Plans />}{cur === 'concessions' && <Concessions />}{cur === 'transactions' && <Transactions />}{cur === 'reminders' && <Reminders />}
    </>
  );
}
