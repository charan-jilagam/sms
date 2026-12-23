import { useState } from 'react';
import { Plus, Pencil, Trash2, Users } from 'lucide-react';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { fdate } from '../lib/format.js';
import { Badge, Button, Card, FormModal, Input, Modal, PageHead, Select, Stat, Table, Textarea, ErrorBox, useConfirm, useToast } from '../components/ui.jsx';

// The phase is worked out from the dates on every read (server side); only "closed" is a manual switch.
const PHASE = { open: ['Open now', 'ok'], upcoming: ['Opens soon', 'warn'], ended: ['Ended', 'gray'], closed: ['Closed', 'bad'] };
const phaseBadge = (s) => { const [label, tone] = PHASE[s.phase] || ['—', 'gray']; return <Badge tone={tone}>{label}</Badge>; };

function SessionForm({ initial, classes, onClose, onDone }) {
  const editing = !!initial?.id;
  const [f, setF] = useState({
    name: initial?.name || '', academic_year: initial?.academic_year || '', starts_on: initial?.starts_on || '', ends_on: initial?.ends_on || '',
    seats: initial?.seats ?? '', class_id: initial?.class_id ?? '', status: initial?.status || 'open', notes: initial?.notes || '',
  });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const submit = async () => {
    const body = { ...f, seats: f.seats === '' || f.seats == null ? null : Number(f.seats), class_id: f.class_id === '' ? null : Number(f.class_id) };
    if (editing) await api.put(`/admissions/sessions/${initial.id}`, body);
    else await api.post('/admissions/sessions', body);
    onDone(editing ? 'Session updated' : 'Session created');
  };
  return (
    <FormModal title={editing ? `Edit ${initial.name}` : 'New admission session'} onClose={onClose} onSubmit={submit} submitLabel={editing ? 'Save changes' : 'Create session'} size="wide">
      <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
        <Input label="Session name" value={f.name} onChange={set('name')} placeholder="e.g. Nursery intake, Class 6 Round 2" required />
        <Input label="Academic year" value={f.academic_year} onChange={set('academic_year')} placeholder="e.g. 2027-28" />
        <Input label="Applications open on" type="date" value={f.starts_on} onChange={set('starts_on')} required />
        <Input label="Applications close on" type="date" value={f.ends_on} onChange={set('ends_on')} required hint="Last day, inclusive" />
        <Input label="Seats" type="number" min="0" value={f.seats} onChange={set('seats')} hint="Leave empty for no limit" />
        <Select label="Intake class" value={f.class_id} onChange={set('class_id')} placeholder="Any class" options={(classes || []).map((c) => ({ value: c.id, label: c.label }))} />
        {editing && <Select label="Switch" value={f.status} onChange={set('status')} options={[{ value: 'open', label: 'Open (follows the dates)' }, { value: 'closed', label: 'Closed (stop taking students)' }]} />}
        <Textarea label="Notes for staff" value={f.notes} onChange={set('notes')} full />
      </div>
    </FormModal>
  );
}

function AdmittedList({ session, onClose }) {
  const rows = useFetch(`/admissions/sessions/${session.id}/students`);
  return (
    <Modal title={`Admitted through ${session.name}`} onClose={onClose} size="wide" footer={<Button onClick={onClose}>Close</Button>}>
      <ErrorBox error={rows.error} />
      <Table loading={rows.loading} rows={rows.data?.rows || []} empty="Nobody has been admitted through this session yet"
        columns={[
          { title: 'Student', render: (r) => <b>{r.name}</b> },
          { title: 'Admission no.', key: 'admission_no' },
          { title: 'Class', render: (r) => r.class_label || '-' },
          { title: 'Admitted on', render: (r) => fdate(r.admitted_on) },
        ]} />
    </Modal>
  );
}

export default function Admissions() {
  const toast = useToast(); const [ask, node] = useConfirm();
  const list = useFetch('/admissions/sessions');
  const classes = useFetch('/classes');
  const [editing, setEditing] = useState(null);   // null | {} for new | session row
  const [viewing, setViewing] = useState(null);
  const rows = list.data?.rows || [];
  const openNow = rows.filter((r) => r.accepting).length;
  const admitted = rows.reduce((n, r) => n + r.admitted, 0);

  const remove = async (s) => {
    if (!(await ask({ title: 'Delete session?', message: `Delete "${s.name}"? Sessions with admitted students cannot be deleted; close them instead.`, danger: true, confirm: 'Delete' }))) return;
    try { await api.del(`/admissions/sessions/${s.id}`); toast('Session deleted'); list.reload(); }
    catch (e) { toast(e.message, 'bad'); }
  };

  return (
    <>
      <PageHead title="Admission sessions" sub="Intake windows with dates, seats and an optional class. Students enrolled through a session count against its seats.">
        <Button variant="primary" icon={Plus} onClick={() => setEditing({})}>New session</Button>
      </PageHead>
      <div className="grid g2" style={{ marginBottom: 16 }}>
        <Stat label="Open for applications" value={openNow} sub="Within dates and not full" />
        <Stat label="Students admitted via sessions" value={admitted} sub={`${rows.length} session${rows.length === 1 ? '' : 's'}`} />
      </div>
      <ErrorBox error={list.error} retry={list.reload} />
      <Card pad={false}>
        <Table loading={list.loading} rows={rows} empty="No admission sessions yet. Create one to open applications for an intake."
          columns={[
            { title: 'Session', render: (r) => <><b>{r.name}</b><div className="muted small">{r.academic_year || 'No academic year'}</div></> },
            { title: 'Window', render: (r) => <span className="nowrap">{fdate(r.starts_on)} – {fdate(r.ends_on)}</span> },
            { title: 'Intake class', render: (r) => r.class_label || 'Any class' },
            { title: 'Seats', render: (r) => <span className="nowrap">{r.admitted} / {r.seats ?? '∞'}{r.seats != null && r.seats_left === 0 && <span className="muted small"> · full</span>}</span> },
            { title: 'Status', render: (r) => phaseBadge(r) },
            { title: '', align: 'right', render: (r) => (
              <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                <Button size="sm" variant="ghost" icon={Users} onClick={() => setViewing(r)}>Students</Button>
                <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}>Edit</Button>
                <Button size="sm" variant="ghost" icon={Trash2} onClick={() => remove(r)} aria-label={`Delete ${r.name}`} />
              </div>) },
          ]} />
      </Card>
      {editing && <SessionForm initial={editing.id ? editing : null} classes={classes.data?.rows || []} onClose={() => setEditing(null)}
        onDone={(msg) => { setEditing(null); toast(msg); list.reload(); }} />}
      {viewing && <AdmittedList session={viewing} onClose={() => setViewing(null)} />}
      {node}
    </>
  );
}
