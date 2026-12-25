import { useState } from 'react';
import { FileSignature, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { cap, fdate, today } from '../lib/format.js';
import { Alert, Badge, Button, Card, ErrorBox, FormModal, Input, Loading, Modal, PageHead, Select, Table, Textarea, useConfirm, useToast } from '../components/ui.jsx';
import { BrandHead, PrintModal } from '../components/brand.jsx';

const KINDS = [{ value: 'offer', label: 'Offer letter' }, { value: 'relieving', label: 'Relieving letter' }, { value: 'experience', label: 'Experience certificate' }];

/** The printed letter, on the school letterhead. */
export function LetterSheet({ id, onClose }) {
  const { data, loading } = useFetch(`/hr/documents/${id}`);
  const d = data?.doc;
  return (
    <PrintModal title={d?.title || 'Letter'} onClose={onClose}>
      {loading ? <Loading rows={3} /> : d && <>
        <BrandHead brand={data.brand} />
        <div className="row between" style={{ margin: '14px 0' }}><span>Ref: <b>{d.ref_no}</b></span><span>Date: <b>{fdate(d.issued_on)}</b></span></div>
        <div style={{ marginBottom: 6 }}><b>To,</b><br />{data.employee.name}{data.employee.designation ? <><br />{data.employee.designation}</> : null}<br />Employee ID: {data.employee.emp_code}</div>
        <h3 style={{ textAlign: 'center', textDecoration: 'underline', margin: '16px 0' }}>{d.title.toUpperCase()}</h3>
        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>{d.body}</div>
        <div className="sign-row" style={{ marginTop: 70 }}><span>{d.kind === 'offer' ? 'Accepted by (signature and date)' : 'Prepared by'}</span><span>Principal / Authorised signatory</span></div>
      </>}
    </PrintModal>
  );
}

function Compose({ onClose, onSaved }) {
  const toast = useToast(); const emps = useFetch('/hr/employees'); const [f, setF] = useState({ employee_id: '', kind: 'offer', join_date: today(), designation: '', probation_months: 6, accept_by: '', last_working_day: '', resignation_date: '' });
  const [draft, setDraft] = useState(null); const [busy, setBusy] = useState(false); const set = (k) => (v) => { setF((x) => ({ ...x, [k]: v })); setDraft(null); };
  const body = () => ({ ...f, employee_id: Number(f.employee_id), probation_months: Number(f.probation_months || 0), join_date: f.join_date || null, accept_by: f.accept_by || null, last_working_day: f.last_working_day || null, resignation_date: f.resignation_date || null, designation: f.designation || null });
  const make = async () => { if (!f.employee_id) { toast('Choose a staff member', 'bad'); return; } setBusy(true); try { setDraft(await api.post('/hr/documents/draft', body())); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); } };
  return (
    <Modal title="New letter" size="wide" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button loading={busy} onClick={make}>{draft ? 'Redraft' : 'Draft the letter'}</Button>
      <Button variant="primary" icon={FileSignature} disabled={!draft} onClick={async () => { try { const r = await api.post('/hr/documents', { ...body(), title: draft.title, body: draft.body }); onSaved(r.id); } catch (e) { toast(e.message, 'bad'); } }}>Save letter</Button></>}>
      <div className="form-grid">
        <Select label="Staff member *" value={f.employee_id} onChange={set('employee_id')} placeholder="Choose" options={(emps.data?.rows || []).map((e) => ({ value: e.id, label: `${e.name} (${e.emp_code})` }))} /><Select label="Letter *" value={f.kind} onChange={set('kind')} options={KINDS} />
        {f.kind === 'offer' ? <><Input label="Joining date *" type="date" value={f.join_date} onChange={set('join_date')} /><Input label="Designation" value={f.designation} onChange={set('designation')} hint="Defaults to the designation on the staff record" /><Input label="Probation (months)" type="number" min="0" max="24" value={f.probation_months} onChange={set('probation_months')} /><Input label="Accept by" type="date" value={f.accept_by} onChange={set('accept_by')} /></>
          : <><Input label="Last working day *" type="date" value={f.last_working_day} onChange={set('last_working_day')} />{f.kind === 'relieving' && <Input label="Resignation date" type="date" value={f.resignation_date} onChange={set('resignation_date')} />}</>}
      </div>
      {draft ? <div className="stack" style={{ marginTop: 12 }}><Alert>Read and edit the text if you need to. It is saved exactly as shown.</Alert><Input label="Title" value={draft.title} onChange={(v) => setDraft({ ...draft, title: v })} /><Textarea label="Letter text" className="grow-edit" style={{ minHeight: 300 }} value={draft.body} onChange={(v) => setDraft({ ...draft, body: v })} /></div>
        : <p className="muted small">Salary, timings and service dates are filled in from the staff record and the shift.</p>}
    </Modal>
  );
}

export default function HRLetters() {
  const toast = useToast(); const [ask, node] = useConfirm(); const [kind, setKind] = useState(''); const { data, loading, error, reload } = useFetch(`/hr/documents${kind ? `?kind=${kind}` : ''}`, [kind]); const [add, setAdd] = useState(false); const [view, setView] = useState(null); const [edit, setEdit] = useState(null);
  const open = async (id) => { try { const r = await api.get(`/hr/documents/${id}`); setEdit({ id, title: r.doc.title, body: r.doc.body }); } catch (e) { toast(e.message, 'bad'); } };
  const del = async (l) => { if (!(await ask({ title: 'Delete this letter?', message: `${l.title} for ${l.employee_name} (${l.ref_no})`, confirm: 'Delete', danger: true }))) return; try { await api.del(`/hr/documents/${l.id}`); reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <PageHead title="Offer & relieving letters" sub="Draft from the staff record, edit, then print on the school letterhead."><Select value={kind} onChange={setKind} placeholder="All letters" options={KINDS} aria-label="Letter type" /><Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>New letter</Button></PageHead>
      <ErrorBox error={error} retry={reload} />
      <Card pad={false}><Table loading={loading} rows={data?.rows} empty="No letters issued yet" columns={[{ title: 'Ref', render: (l) => <b className="mono">{l.ref_no}</b> }, { title: 'Letter', render: (l) => <Badge>{cap(l.kind)}</Badge> }, { title: 'Staff', render: (l) => <div><b>{l.employee_name}</b><div className="muted small">{l.emp_code}</div></div> }, { title: 'Issued', render: (l) => fdate(l.issued_on) },
        { title: '', render: (l) => <div className="row end" style={{ flexWrap: 'nowrap' }}><Button size="sm" icon={Printer} onClick={() => setView(l.id)}>View / print</Button><Button size="sm" variant="ghost" icon={Pencil} aria-label="Edit text" onClick={() => open(l.id)} /><Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete" onClick={() => del(l)} /></div> }]} /></Card>
      {add && <Compose onClose={() => setAdd(false)} onSaved={(id) => { setAdd(false); reload(); setView(id); }} />}{view && <LetterSheet id={view} onClose={() => setView(null)} />}
      {edit && <FormModal title="Edit letter" size="wide" onClose={() => setEdit(null)} onSubmit={async () => { await api.put(`/hr/documents/${edit.id}`, { title: edit.title, body: edit.body }); setEdit(null); toast('Saved'); }}><Input label="Title" value={edit.title} onChange={(v) => setEdit({ ...edit, title: v })} /><Textarea label="Text" style={{ minHeight: 300 }} value={edit.body} onChange={(v) => setEdit({ ...edit, body: v })} /></FormModal>}{node}
    </>
  );
}
