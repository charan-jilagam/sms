import { usePageTab } from '../lib/hooks.js';
import { useEffect, useState } from 'react';
import { Plus, Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { Alert, Badge, Button, Card, Empty, FormModal, Input, Modal, PageHead, Select, StatusBadge, Table, Tabs, Textarea, useToast } from '../components/ui.jsx';
import { fdate, money, today, cap } from '../lib/format.js';
import { LetterSheet } from './HRLetters.jsx';

function Slip({ p, emp, onClose }) {
  return <Modal title={`Payslip · ${p.month}`} onClose={onClose} footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" icon={Printer} onClick={() => window.print()}>Print</Button></>}><div className="print-area">
    <dl className="kv"><dt>Employee</dt><dd><b>{p.name}</b> ({p.emp_code})</dd><dt>Designation</dt><dd>{p.designation || cap(p.type)}</dd><dt>Days paid</dt><dd>{p.present_days} of {p.working_days}</dd><dt>Status</dt><dd><StatusBadge status={p.status} />{p.paid_on && ` on ${fdate(p.paid_on)}`}</dd></dl><hr className="sep" />
    {[['Basic', p.basic], ['Allowances', p.allowances], ['Bonus', p.bonus]].map(([l, v]) => <div key={l} className="row between"><span>{l}</span><span>{money(v)}</span></div>)}
    {[['Fixed deductions', p.deductions], ['Leave deduction', p.leave_deduction]].map(([l, v]) => <div key={l} className="row between"><span className="muted">{l}</span><span>− {money(v)}</span></div>)}<hr className="sep" /><div className="row between"><b>Net pay</b><b style={{ fontSize: 22 }}>{money(p.net)}</b></div></div></Modal>;
}

const LEAVE_TYPES = [{ value: 'casual', label: 'Casual leave' }, { value: 'sick', label: 'Sick leave' }, { value: 'earned', label: 'Earned leave' }, { value: 'unpaid', label: 'Leave without pay' }];
const PARTS = [{ value: 'full', label: 'Full day(s)' }, { value: 'first_half', label: 'Half day: morning' }, { value: 'second_half', label: 'Half day: afternoon' }];

/** Leave request: full or half days, with the balance left and how many days would be Loss of Pay (LOP) before sending. */
function LeaveForm({ bal, onClose, onSent }) {
  const [f, setF] = useState({ leave_type: 'casual', day_part: 'full', from_date: today(), to_date: today(), reason: '' }); const [pv, setPv] = useState(null); const [pvErr, setPvErr] = useState('');
  const set = (k) => (v) => setF((x) => { const n = { ...x, [k]: v }; if (k === 'day_part' && v !== 'full') n.to_date = n.from_date; if (k === 'from_date' && (n.day_part !== 'full' || v > n.to_date)) n.to_date = v; return n; });
  useEffect(() => {
    let live = true; setPvErr('');
    const t = setTimeout(() => { api.post('/hr/leaves/preview', f).then((r) => live && setPv(r)).catch((e) => { if (live) { setPv(null); setPvErr(e.message); } }); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [f.leave_type, f.day_part, f.from_date, f.to_date]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = bal?.types?.find((x) => x.code === f.leave_type);
  return (
    <FormModal title="Apply for leave" submitLabel="Send to admin" onClose={onClose} onSubmit={async () => { await api.post('/hr/leaves', f); onSent(); }}>
      <div className="form-grid">
        <Select label="Type" value={f.leave_type} onChange={set('leave_type')} options={LEAVE_TYPES} /><Select label="Duration" value={f.day_part} onChange={set('day_part')} options={t && !t.allow_half_day ? PARTS.slice(0, 1) : PARTS} />
        <Input label={f.day_part === 'full' ? 'From' : 'Date'} type="date" value={f.from_date} onChange={set('from_date')} required />{f.day_part === 'full' && <Input label="To" type="date" min={f.from_date} value={f.to_date} onChange={set('to_date')} required />}
        <Textarea full label="Reason" value={f.reason} onChange={set('reason')} />
      </div>
      {t && t.paid && <p className="muted small" style={{ margin: 0 }}>{t.name}: {t.remaining} of {t.quota} paid days left this leave year ({bal.leave_year}).</p>}
      {pvErr && <Alert tone="warn">{pvErr}</Alert>}
      {pv && <Alert tone={pv.lop_days > 0 ? 'warn' : 'ok'}>This request covers <b>{pv.days}</b> working {pv.days === 1 ? 'day' : 'days'}{pv.lop_days > 0 ? <>, of which <b>{pv.lop_days}</b> will be <b>loss of pay</b> and deducted from salary.</> : ', all paid.'}</Alert>}
    </FormModal>
  );
}

export default function MyWork() {
  const toast = useToast(); const [tab, setTab] = usePageTab('my-work', 'leave'); const leaves = useFetch('/hr/leaves'); const slips = useFetch('/hr/my/payslips'); const [f, setF] = useState(false); const [slip, setSlip] = useState(null); const bal = useFetch('/hr/leave-balance'); const docs = useFetch(tab === 'letters' ? '/hr/my/documents' : null, [tab]); const [doc, setDoc] = useState(null);
  const emp = slips.data?.employee;
  return (
    <>
      <PageHead title="My leave & payslips" sub={emp ? `${emp.name} · ${emp.emp_code}` : ''}>{tab === 'leave' && emp && <Button variant="primary" icon={Plus} onClick={() => setF(true)}>Apply for leave</Button>}</PageHead>
      {!slips.loading && !emp && <Alert tone="warn">No HR record is linked to your account yet. Ask the admin to link it.</Alert>}
      {tab === 'leave' && bal.data && <div className="grid g4" style={{ marginTop: 12 }}>{bal.data.types.filter((x) => x.paid).map((x) => <div key={x.code} className="stat"><div className="label">{x.name}</div><div className="value mono">{x.remaining}<span className="muted" style={{ fontSize: 14 }}> / {x.quota}</span></div><div className="sub">paid days left · {x.used_paid} used</div></div>)}</div>}
      <div style={{ margin: '14px 0' }}><Tabs value={tab} onChange={setTab} tabs={[{ id: 'leave', label: 'My leave' }, { id: 'pay', label: 'Payslips' }, { id: 'letters', label: 'My letters' }]} /></div>
      {tab === 'letters' ? <Card pad={false}><Table loading={docs.loading} rows={docs.data?.rows} empty="No letters issued to you yet" onRowClick={(d) => setDoc(d.id)} columns={[{ title: 'Ref', render: (d) => <b>{d.ref_no}</b> }, { title: 'Letter', render: (d) => d.title }, { title: 'Issued', render: (d) => fdate(d.issued_on) }, { title: '', render: () => <Printer size={16} /> }]} /></Card>
      : tab === 'leave' ? <Card pad={false}><Table loading={leaves.loading} rows={leaves.data?.rows} empty="No leave applied" columns={[{ title: 'Dates', render: (l) => (l.day_part && l.day_part !== 'full' ? `${fdate(l.from_date)} (half day)` : `${fdate(l.from_date)} → ${fdate(l.to_date)}`) }, { title: 'Type', render: (l) => <Badge>{cap(l.leave_type)}</Badge> }, { title: 'Days', align: 'right', render: (l) => (<>{l.days}{l.lop_days > 0 ? <div className="small" style={{ color: 'var(--bad)' }}>{l.lop_days} LOP</div> : null}</>) }, { title: 'Reason', key: 'reason' }, { title: 'Status', render: (l) => <div><StatusBadge status={l.status} />{l.decision_note && <div className="muted small">{l.decision_note}</div>}</div> }, { title: '', render: (l) => l.status === 'pending' && <Button size="sm" onClick={async () => { await api.post(`/hr/leaves/${l.id}/cancel`); leaves.reload(); }}>Cancel</Button> }]} /></Card>
        : <Card pad={false}><Table loading={slips.loading} rows={slips.data?.rows} empty="No payslips published yet" onRowClick={setSlip} columns={[{ title: 'Month', render: (p) => <b>{p.month}</b> }, { title: 'Days', render: (p) => `${p.present_days}/${p.working_days}` }, { title: 'Net pay', render: (p) => money(p.net), align: 'right' }, { title: 'Status', render: (p) => <StatusBadge status={p.status} /> }]} /></Card>}
      {f && <LeaveForm bal={bal.data} onClose={() => setF(false)} onSent={() => { setF(false); leaves.reload(); bal.reload(); toast('Sent for approval'); }} />}
      {slip && <Slip p={slip} onClose={() => setSlip(null)} />}{doc && <LetterSheet id={doc} onClose={() => setDoc(null)} />}
    </>
  );
}
