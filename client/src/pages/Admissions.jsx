import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Users, Copy, ExternalLink, FileText, Upload, LayoutGrid, List, CalendarClock, UserCheck, CheckCircle2, XCircle } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, usePageTab } from '../lib/hooks.js';
import { fdate, fdatetime, cap } from '../lib/format.js';
import { Alert, Badge, Button, Card, FormModal, Input, Modal, PageHead, Select, SearchBox, Stat, Table, Tabs, Textarea, ErrorBox, Loading, useConfirm, useToast } from '../components/ui.jsx';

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


const STATUS = { new: ['Received', 'info'], shortlisted: ['Shortlisted', 'info'], interview: ['Interview', 'warn'], offered: ['Seat offered', 'ok'], admitted: ['Admitted', 'ok'], rejected: ['Not selected', 'bad'], withdrawn: ['Withdrawn', 'gray'] };
const COLUMNS = ['new', 'shortlisted', 'interview', 'offered', 'admitted'];
const sBadge = (st) => <Badge tone={STATUS[st]?.[1] || 'gray'}>{STATUS[st]?.[0] || st}</Badge>;
const DOC_LABEL = { birth_certificate: 'Birth certificate', photo: 'Photo', marksheet: 'Report card', transfer_certificate: 'Transfer certificate', address_proof: 'Address proof', other: 'Other' };
const applyLink = (code) => `${window.location.origin}/apply${code ? `?school=${encodeURIComponent(code)}` : ''}`;

/* ---------------- office entry / edit of an application ---------------- */
function AppForm({ initial, sessions, classNames, onClose, onDone }) {
  const editing = !!initial?.id;
  const [f, setF] = useState({ session_id: initial?.session_id ? String(initial.session_id) : '', applying_class: initial?.applying_class || '', applicant_name: initial?.applicant_name || '', dob: initial?.dob || '', gender: initial?.gender || '', blood_group: initial?.blood_group || '', guardian_name: initial?.guardian_name || '', relation: initial?.relation || 'Father', mobile: initial?.mobile || '', alt_mobile: initial?.alt_mobile || '', email: initial?.email || '', address: initial?.address || '', previous_school: initial?.previous_school || '', previous_class: initial?.previous_class || '', message: initial?.message || '', source: initial?.source || 'walk_in' });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return <FormModal title={editing ? `Edit ${initial.ref_no}` : 'New application'} size="wide" submitLabel={editing ? 'Save' : 'Add application'} onClose={onClose} onSubmit={async () => {
    const body = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));
    if (editing) await api.put(`/admissions/applications/${initial.id}`, { ...f, session_id: f.session_id || null }); else await api.post('/admissions/applications', body);
    onDone(editing ? 'Application updated' : 'Application added');
  }}>
    <div className="form-grid">
      <Select label="Admission session" value={f.session_id} onChange={set('session_id')} placeholder="None" options={sessions.map((s) => ({ value: String(s.id), label: s.name }))} />
      <Select label="Class applying for *" value={f.applying_class} onChange={set('applying_class')} placeholder="Choose" options={classNames} required />
      <Input full label="Child's name *" value={f.applicant_name} onChange={set('applicant_name')} required />
      <Input label="Date of birth" type="date" value={f.dob} onChange={set('dob')} /><Select label="Gender" value={f.gender} onChange={set('gender')} placeholder="-" options={[{ value: 'male', label: 'Boy' }, { value: 'female', label: 'Girl' }, { value: 'other', label: 'Other' }]} />
      <Input label="Parent / guardian *" value={f.guardian_name} onChange={set('guardian_name')} required /><Select label="Relation" value={f.relation} onChange={set('relation')} options={['Father', 'Mother', 'Guardian']} />
      <Input label="Mobile *" value={f.mobile} onChange={set('mobile')} required /><Input label="Alternate mobile" value={f.alt_mobile} onChange={set('alt_mobile')} />
      <Input label="E-mail" type="email" value={f.email} onChange={set('email')} /><Select label="Came through" value={f.source} onChange={set('source')} disabled={editing} options={[{ value: 'walk_in', label: 'Walk-in' }, { value: 'phone', label: 'Phone' }, { value: 'online', label: 'Online' }]} />
      <Input label="Previous school" value={f.previous_school} onChange={set('previous_school')} /><Input label="Previous class" value={f.previous_class} onChange={set('previous_class')} />
      <Textarea full label="Address" rows={2} value={f.address} onChange={set('address')} /><Textarea full label="Note" rows={2} value={f.message} onChange={set('message')} />
    </div>
  </FormModal>;
}

/* ---------------- admit: creates the student and the logins ---------------- */
function AdmitModal({ app, onClose, onDone }) {
  const toast = useToast(); const classes = useFetch('/classes'); const [classId, setClassId] = useState(''); const [roll, setRoll] = useState(''); const [busy, setBusy] = useState(false); const [warn, setWarn] = useState(''); const [out, setOut] = useState(null);
  const rows = (classes.data?.rows || []).filter((c) => !app.applying_class || c.name === app.applying_class);
  useEffect(() => { if (rows.length === 1 && !classId) setClassId(String(rows[0].id)); }, [rows.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = async (override) => {
    setBusy(true); setWarn('');
    try { setOut(await api.post(`/admissions/applications/${app.id}/admit`, { class_id: Number(classId), roll_no: roll || undefined, override: override || undefined })); }
    catch (e) { if (e.status === 409 && !/already exists/.test(e.message)) setWarn(e.message); else toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  if (out) return <Modal title="Student admitted" onClose={() => onDone(out)} footer={<Button variant="primary" onClick={() => onDone(out)}>Done</Button>}>
    <Alert tone="ok"><b>{app.applicant_name}</b> is now a student in <b>{out.class_label}</b>. Admission no. <b>{out.admission_no}</b>.</Alert>
    <p className="small muted">Copy these passwords now. They are shown only once. Each person must change the password at first sign-in.</p>
    {[['Parent', out.parent_login], ['Student', out.student_login]].map(([who, c]) => c && <div className="copy-row" key={who} style={{ marginBottom: 8 }}><b>{who}</b><code>{c.login} / {c.temp_password}</code><Button size="sm" icon={Copy} onClick={() => navigator.clipboard?.writeText(`${c.login} / ${c.temp_password}`)}>Copy</Button></div>)}
  </Modal>;
  return <Modal title={`Admit ${app.applicant_name}`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={UserCheck} loading={busy} disabled={!classId} onClick={() => go(false)}>Admit student</Button></>}>
    <p className="muted" style={{ marginTop: 0 }}>This creates the student record, an admission number, and logins for the student and the parent ({app.mobile}).</p>
    {warn && <Alert tone="warn">{warn} <Button size="sm" onClick={() => go(true)}>Admit anyway</Button></Alert>}
    <div className="form-grid"><Select label="Class and section *" value={classId} onChange={setClassId} placeholder="Choose" options={rows.map((c) => ({ value: String(c.id), label: c.label }))} /><Input label="Roll number" value={roll} onChange={setRoll} hint="Optional" /></div>
  </Modal>;
}

/* ---------------- one application ---------------- */
function Detail({ id, sessions, classNames, onClose, onChanged }) {
  const toast = useToast(); const [ask, node] = useConfirm(); const { data: a, loading, error, reload } = useFetch(`/admissions/applications/${id}`, [id]);
  const [when, setWhen] = useState(''); const [note, setNote] = useState(''); const [pub, setPub] = useState(false); const [admit, setAdmit] = useState(false); const [edit, setEdit] = useState(false); const [busy, setBusy] = useState('');
  const refresh = () => { reload(); onChanged(); };
  const move = async (to) => {
    let body = { status: to, note: note || undefined };
    if (to === 'interview') { if (!when) { toast('Choose the interview date and time first', 'bad'); return; } body.interview_at = when; }
    if (['rejected', 'withdrawn'].includes(to) && !(await ask({ title: `Mark as ${STATUS[to][0].toLowerCase()}?`, message: 'The parent is told by SMS or e-mail.', confirm: 'Yes, continue', danger: true }))) return;
    setBusy(to); try { await api.post(`/admissions/applications/${id}/status`, body); setNote(''); toast(`Marked ${STATUS[to][0].toLowerCase()}`); refresh(); } catch (e) { toast(e.message, 'bad'); } setBusy('');
  };
  const addNote = async () => { if (!note.trim()) return; try { await api.post(`/admissions/applications/${id}/note`, { note, visible_to_parent: pub }); setNote(''); setPub(false); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const openDoc = async (d) => { try { const b = await api.blob(`/admissions/applications/${id}/docs/${d.id}`); window.open(URL.createObjectURL(b), '_blank', 'noopener'); } catch (e) { toast(e.message, 'bad'); } };
  const upload = async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { const fd = new FormData(); fd.append('docs', f); fd.append('doc_kinds', 'other'); await api.upload(`/admissions/applications/${id}/docs`, fd); reload(); onChanged(); } catch (er) { toast(er.message, 'bad'); } };
  const dropDoc = async (d) => { if (!(await ask({ title: 'Delete this document?', message: d.original_name, confirm: 'Delete', danger: true }))) return; try { await api.del(`/admissions/applications/${id}/docs/${d.id}`); reload(); onChanged(); } catch (e) { toast(e.message, 'bad'); } };
  const remove = async () => { if (!(await ask({ title: 'Delete this application?', message: 'The application, its history and documents are removed.', confirm: 'Delete', danger: true }))) return; try { await api.del(`/admissions/applications/${id}`); onChanged(); onClose(); } catch (e) { toast(e.message, 'bad'); } };
  return <Modal title={a ? `${a.applicant_name} · ${a.ref_no}` : 'Application'} size="wide" onClose={onClose} footer={a && <>{a.status !== 'admitted' && <Button variant="ghost" icon={Trash2} onClick={remove}>Delete</Button>}<span className="grow" />{a.status !== 'admitted' && <Button icon={Pencil} onClick={() => setEdit(true)}>Edit</Button>}{['new', 'shortlisted', 'interview', 'offered'].includes(a.status) && <Button variant="primary" icon={UserCheck} onClick={() => setAdmit(true)}>Admit</Button>}</>}>
    <ErrorBox error={error} />{loading && !a ? <Loading /> : a && <div className="stack">
      <div className="row between"><div>{sBadge(a.status)} <span className="muted small">{a.session_name || 'No session'} · class {a.applying_class} · {a.source.replace('_', ' ')} · {fdate(a.created_at)}</span></div>{a.interview_at && a.status === 'interview' && <Badge tone="warn"><CalendarClock size={13} /> {a.interview_at.replace('T', ' ')}</Badge>}</div>
      <div className="grid g2">
        <Card title="Child"><div className="small" style={{ lineHeight: 1.9 }}><b>{a.applicant_name}</b>{a.gender ? ` · ${cap(a.gender)}` : ''}<br />Born {a.dob ? fdate(a.dob) : '-'}{a.blood_group ? ` · ${a.blood_group}` : ''}<br />Previous school: {a.previous_school || '-'}{a.previous_class ? ` (${a.previous_class})` : ''}</div></Card>
        <Card title="Parent"><div className="small" style={{ lineHeight: 1.9 }}><b>{a.guardian_name}</b> ({a.relation || 'Guardian'})<br />{a.mobile}{a.alt_mobile ? ` · ${a.alt_mobile}` : ''}<br />{a.email || 'No e-mail'}<br />{a.address || ''}</div></Card>
      </div>
      {a.message && <Alert>{a.message}</Alert>}
      {a.next?.length > 0 && a.status !== 'admitted' && <Card title="Move this application">
        <div className="form-grid"><Input label="Interview date and time" type="datetime-local" value={when} onChange={setWhen} hint="Needed for “Interview”" /><Input label="Note (optional)" value={note} onChange={setNote} placeholder="The parent can see this note" /></div>
        <div className="row" style={{ marginTop: 12 }}>{a.next.map((to) => <Button key={to} size="sm" variant={['rejected', 'withdrawn'].includes(to) ? 'ghost' : undefined} icon={to === 'interview' ? CalendarClock : to === 'rejected' ? XCircle : to === 'offered' ? CheckCircle2 : undefined} loading={busy === to} onClick={() => move(to)}>{STATUS[to][0]}</Button>)}</div>
        <p className="small muted" style={{ marginBottom: 0 }}>The parent is told by SMS or e-mail whenever the status changes.</p></Card>}
      <div className="grid g2">
        <Card title={`Documents (${a.documents.length})`} action={a.documents.length < 4 && <label className="btn btn-sm"><Upload size={14} /> Add<input type="file" hidden accept="application/pdf,image/jpeg,image/png,image/webp" onChange={upload} /></label>}>
          {a.documents.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No documents were attached.</p> : a.documents.map((d) => <div className="row" key={d.id} style={{ flexWrap: 'nowrap', marginBottom: 6 }}><FileText size={16} /><span className="grow small"><b>{DOC_LABEL[d.kind] || d.kind}</b> · {d.original_name}</span><Button size="sm" variant="ghost" icon={ExternalLink} onClick={() => openDoc(d)}>Open</Button><Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete document" onClick={() => dropDoc(d)} /></div>)}</Card>
        <Card title="History and notes"><div className="tl" style={{ maxHeight: 260, overflow: 'auto' }}>{a.events.map((e) => <div className="tl-i" key={e.id}><b>{STATUS[e.status]?.[0] || e.status}</b> <span className="small muted">{fdatetime(e.created_at)}{e.by_name ? ` · ${e.by_name}` : ''}{e.public ? ' · parent can see' : ''}</span>{e.note && <div className="small">{e.note}</div>}</div>)}</div>
          <div className="row" style={{ marginTop: 8 }}><Input value={note} onChange={setNote} placeholder="Add a note" aria-label="Note" /><label className="row small"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} /> parent can see</label><Button size="sm" onClick={addNote}>Add</Button></div></Card>
      </div>
    </div>}
    {admit && a && <AdmitModal app={a} onClose={() => setAdmit(false)} onDone={() => { setAdmit(false); refresh(); }} />}
    {edit && a && <AppForm initial={a} sessions={sessions} classNames={classNames} onClose={() => setEdit(false)} onDone={(m) => { setEdit(false); toast(m); refresh(); }} />}{node}
  </Modal>;
}

/* ---------------- applications: board and list ---------------- */
function Applications({ sessions, classNames, onChanged }) {
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [sess, setSess] = useState(''); const [view, setView] = useState('board'); const [open, setOpen] = useState(null); const [adding, setAdding] = useState(false); const toast = useToast();
  const url = `/admissions/applications?${[q && `q=${encodeURIComponent(q)}`, status && `status=${status}`, sess && `session_id=${sess}`].filter(Boolean).join('&')}`;
  const { data, loading, error, reload } = useFetch(url, [q, status, sess]); const rows = data?.rows || [];
  const changed = () => { reload(); onChanged(); };
  const byCol = useMemo(() => Object.fromEntries(COLUMNS.map((c) => [c, rows.filter((r) => r.status === c)])), [rows]);
  const closed = rows.filter((r) => ['rejected', 'withdrawn'].includes(r.status));
  const card = (r) => <button className="app-card" key={r.id} onClick={() => setOpen(r.id)}><b>{r.applicant_name}</b><span className="small">Class {r.applying_class} · {r.guardian_name}</span><span className="small">{r.mobile} · {fdate(r.created_at)}{r.docs ? ` · ${r.docs} doc${r.docs === 1 ? '' : 's'}` : ''}</span>{r.status === 'interview' && r.interview_at && <span className="small" style={{ color: 'var(--warn)' }}>{r.interview_at.replace('T', ' ')}</span>}</button>;
  return <>
    <div className="row" style={{ marginBottom: 12 }}>
      <div style={{ width: 260 }}><SearchBox value={q} onChange={setQ} placeholder="Name, mobile, reference" /></div>
      <Select value={status} onChange={setStatus} placeholder="Every status" options={Object.entries(STATUS).map(([v, [l]]) => ({ value: v, label: l }))} aria-label="Status" />
      <Select value={sess} onChange={setSess} placeholder="Every session" options={sessions.map((s) => ({ value: String(s.id), label: s.name }))} aria-label="Session" />
      <span className="grow" />
      <div className="tabs" role="group" aria-label="View"><button className={`tab ${view === 'board' ? 'on' : ''}`} onClick={() => setView('board')}><LayoutGrid size={14} /> Board</button><button className={`tab ${view === 'list' ? 'on' : ''}`} onClick={() => setView('list')}><List size={14} /> List</button></div>
      <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>New application</Button>
    </div>
    <ErrorBox error={error} retry={reload} />
    {loading && !data ? <Loading /> : view === 'board' ? <>
      <div className="pipe">{COLUMNS.map((c) => <div className="pipe-col" key={c}><h5><span>{STATUS[c][0]}</span><span>{byCol[c].length}</span></h5>{byCol[c].map(card)}{byCol[c].length === 0 && <div className="small muted" style={{ padding: 8 }}>None</div>}</div>)}</div>
      {closed.length > 0 && <Card title={`Not selected or withdrawn (${closed.length})`} className="mt" pad={false}><Table rows={closed} onRowClick={(r) => setOpen(r.id)} columns={[{ title: 'Child', render: (r) => <b>{r.applicant_name}</b> }, { title: 'Class', key: 'applying_class' }, { title: 'Parent', render: (r) => `${r.guardian_name} · ${r.mobile}` }, { title: 'Status', render: (r) => sBadge(r.status) }]} /></Card>}
    </> : <Card pad={false}><Table rows={rows} onRowClick={(r) => setOpen(r.id)} empty="No applications match" columns={[{ title: 'Reference', render: (r) => <span className="mono">{r.ref_no}</span> }, { title: 'Child', render: (r) => <div><b>{r.applicant_name}</b><div className="small muted">{r.session_name || 'No session'}</div></div> }, { title: 'Class', key: 'applying_class' }, { title: 'Parent', render: (r) => <div>{r.guardian_name}<div className="small muted">{r.mobile}</div></div> }, { title: 'Applied', render: (r) => fdate(r.created_at) }, { title: 'Status', render: (r) => sBadge(r.status) }]} /></Card>}
    {open && <Detail id={open} sessions={sessions} classNames={classNames} onClose={() => setOpen(null)} onChanged={changed} />}
    {adding && <AppForm sessions={sessions} classNames={classNames} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); toast(m); changed(); }} />}
  </>;
}

/* ---------------- overview ---------------- */
function Overview({ stamp }) {
  const { data, loading, error } = useFetch('/admissions/applications/stats', [stamp]);
  if (loading && !data) return <Loading />; if (error) return <ErrorBox error={error} />;
  const by = data.by_status; const funnel = COLUMNS.map((c) => [c, by[c]]); const top = Math.max(1, ...funnel.map(([, n]) => n));
  return <div className="stack">
    <div className="grid g4"><Stat label="Applications" value={data.total} sub={`${data.last_7_days} in the last 7 days`} /><Stat label="Waiting for a decision" value={by.new + by.shortlisted} tone="warn" /><Stat label="Seats offered" value={by.offered} tone="ok" /><Stat label="Admitted" value={by.admitted} sub={`${data.conversion}% of applications`} tone="ok" /></div>
    <div className="grid g2">
      <Card title="Pipeline">{funnel.map(([c, n]) => <div key={c} style={{ marginBottom: 10 }}><div className="row between small"><b>{STATUS[c][0]}</b><span>{n}</span></div><div className="mini-bar"><i style={{ width: `${(n / top) * 100}%`, background: 'var(--brand)' }} /></div></div>)}<div className="small muted">Not selected {by.rejected} · Withdrawn {by.withdrawn}</div></Card>
      <Card title="Upcoming interviews" pad={false}><Table rows={data.upcoming_interviews} empty="No interviews scheduled" columns={[{ title: 'When', render: (r) => <b>{r.interview_at.replace('T', ' ')}</b> }, { title: 'Child', render: (r) => `${r.applicant_name} (${r.applying_class})` }]} /></Card>
    </div>
    <Card title="Seats by session" pad={false}><Table rows={data.sessions} empty="No sessions yet" columns={[{ title: 'Session', render: (s) => <b>{s.name}</b> }, { title: 'Status', render: (s) => phaseBadge(s) }, { title: 'Seats', render: (s) => s.seats ?? 'No limit' }, { title: 'Offered', render: (s) => s.offered }, { title: 'Admitted', render: (s) => s.admitted }]} /></Card>
  </div>;
}

/* ---------------- portal settings and share link ---------------- */
function Portal() {
  const toast = useToast(); const { data, loading, reload } = useFetch('/admissions/portal'); const { school } = useAuth(); const [f, setF] = useState(null); const [busy, setBusy] = useState(false);
  const v = f || data; if (loading && !data) return <Loading />;
  const link = applyLink(school?.code); const set = (k) => (x) => setF({ ...v, [k]: x });
  const save = async () => { setBusy(true); try { await api.put('/admissions/portal', { instructions: v.instructions, fee_note: v.fee_note, online_open: v.online_open ? 1 : 0 }); setF(null); reload(); toast('Saved'); } catch (e) { toast(e.message, 'bad'); } setBusy(false); };
  return <div className="stack" style={{ maxWidth: 760 }}>
    <Card title="Share the admission form"><p className="muted small" style={{ marginTop: 0 }}>Parents open this link on any phone. No account is needed. Put it on your website, WhatsApp group or poster.</p>
      <div className="copy-row"><code>{link}</code><Button size="sm" icon={Copy} onClick={() => { navigator.clipboard?.writeText(link); toast('Link copied'); }}>Copy</Button><a className="btn btn-sm" href={link} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open</a></div></Card>
    <Card title="Online form settings"><div className="stack">
      <label className="row"><input type="checkbox" checked={!!v.online_open} onChange={(e) => set('online_open')(e.target.checked)} /> Accept online applications (the form also needs an open admission session)</label>
      <Textarea label="Instructions shown on the form" rows={3} value={v.instructions || ''} onChange={set('instructions')} hint="Documents to bring, age rules, interview days" maxLength={1500} />
      <Input label="Fee note" value={v.fee_note || ''} onChange={set('fee_note')} hint="For example: Application is free. Fees are told at the interview." maxLength={300} />
      <div><Button variant="primary" loading={busy} disabled={!f} onClick={save}>Save</Button></div></div></Card>
  </div>;
}

/* ---------------- sessions (unchanged behaviour) ---------------- */
function Sessions({ onChanged }) {
  const toast = useToast(); const [ask, node] = useConfirm();
  const list = useFetch('/admissions/sessions'); const classes = useFetch('/classes');
  const [editing, setEditing] = useState(null); const [viewing, setViewing] = useState(null);
  const rows = list.data?.rows || [];
  const remove = async (s) => {
    if (!(await ask({ title: 'Delete session?', message: `Delete "${s.name}"? Sessions with admitted students cannot be deleted; close them instead.`, danger: true, confirm: 'Delete' }))) return;
    try { await api.del(`/admissions/sessions/${s.id}`); toast('Session deleted'); list.reload(); onChanged(); } catch (e) { toast(e.message, 'bad'); }
  };
  return <>
    <div className="row" style={{ marginBottom: 12 }}><span className="muted small grow">Intake windows with dates, seats and an optional class. Students enrolled through a session count against its seats.</span><Button variant="primary" icon={Plus} onClick={() => setEditing({})}>New session</Button></div>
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
    {editing && <SessionForm initial={editing.id ? editing : null} classes={classes.data?.rows || []} onClose={() => setEditing(null)} onDone={(msg) => { setEditing(null); toast(msg); list.reload(); onChanged(); }} />}
    {viewing && <AdmittedList session={viewing} onClose={() => setViewing(null)} />}{node}
  </>;
}

export default function Admissions() {
  const [tab, setTab] = usePageTab('admissions', 'apps'); const [stamp, setStamp] = useState(0); const sessions = useFetch('/admissions/sessions', [stamp]); const opt = useFetch('/classes');
  const classNames = useMemo(() => [...new Set((opt.data?.rows || []).map((c) => c.name))], [opt.data]);
  const bump = () => setStamp((n) => n + 1);
  return (
    <>
      <PageHead title="Admissions" sub="Online and office applications, from the first form to the first day." />
      <div style={{ marginBottom: 16 }}><Tabs value={tab} onChange={setTab} tabs={[{ id: 'apps', label: 'Applications' }, { id: 'overview', label: 'Overview' }, { id: 'sessions', label: 'Intake sessions' }, { id: 'portal', label: 'Online form & link' }]} /></div>
      {tab === 'apps' && <Applications sessions={sessions.data?.rows || []} classNames={classNames} onChanged={bump} />}
      {tab === 'overview' && <Overview stamp={stamp} />}
      {tab === 'sessions' && <Sessions onChanged={bump} />}
      {tab === 'portal' && <Portal />}
    </>
  );
}
