import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Download, Film, Image as ImageIcon, Megaphone, Pencil, Plus, Trash2, Ban, CheckCheck, RotateCcw, Save } from 'lucide-react';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { cap, fdate, money, today } from '../lib/format.js';
import { Alert, Badge, Button, Card, ErrorBox, FormModal, Input, Loading, PageHead, Select, Stat, Table, Tabs, Textarea, useConfirm, useToast } from '../components/ui.jsx';

const PATHS = { features: '/features', costs: '/costs', announcements: '/announcements', enquiries: '/enquiries' };
const TITLES = { features: ['Screens per school', 'Choose which features each school sees in its application. Changes apply within seconds.'], costs: ['Costs & expenses', 'What it costs to run each school, and who pays: VIDYORA or the school.'], enquiries: ['Website enquiries', 'Messages sent through the contact form on the public website.'], announcements: ['Flyers & notices', 'Share a flyer, a 5-10 second video or an important notice with your schools for a limited time.'] };

const Switch = ({ on, onChange, label }) => <span className="switch"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} aria-label={label} /><span /></span>;

/* ------------------------------------------------------------------ features */
function Features() {
  const toast = useToast(); const [qs, setQs] = useSearchParams();
  const schools = useFetch('/platform/schools'); const cat = useFetch('/platform/features');
  const code = qs.get('school') || schools.data?.rows?.[0]?.code || '';
  const cur = useFetch(code ? `/platform/schools/${code}/features` : null, [code]);
  const [sel, setSel] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => { setSel(cur.data ? new Set(cur.data.enabled) : null); }, [cur.data]);
  const groups = useMemo(() => { const g = {}; for (const f of cat.data?.catalog || []) (g[f.group] = g[f.group] || []).push(f); return g; }, [cat.data]);
  const all = (cat.data?.catalog || []).map((f) => f.key);
  const dirty = sel && cur.data && (sel.size !== cur.data.enabled.length || cur.data.enabled.some((k) => !sel.has(k)));
  const toggle = (k, v) => setSel((s) => { const n = new Set(s); if (v) n.add(k); else n.delete(k); return n; });
  const save = async () => { setBusy(true); try { await api.put(`/platform/schools/${code}/features`, { enabled: all.filter((k) => sel.has(k)) }); toast('Saved. The school sees the change within seconds.'); cur.reload(); schools.reload(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); } };
  if (schools.loading && !schools.data) return <Loading />;
  return (
    <div className="grid" style={{ gridTemplateColumns: 'minmax(220px,300px) minmax(0,1fr)', alignItems: 'start' }}>
      <Card title="Schools" pad={false}>{(schools.data?.rows || []).map((s) => (
        <button key={s.code} className={`nav-pick ${s.code === code ? 'on' : ''}`} onClick={() => setQs({ school: s.code })} style={{ display: 'flex', width: '100%', gap: 10, alignItems: 'center', padding: '12px 16px', border: 0, borderBottom: '1px solid var(--border)', background: s.code === code ? 'var(--brand-soft)' : 'transparent', color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
          <div className="grow"><b>{s.name}</b><div className="small muted">{s.code}</div></div><Badge tone={s.features_on === s.features_total ? 'ok' : 'warn'}>{s.features_on}/{s.features_total}</Badge></button>))}</Card>
      <div className="stack">
        <ErrorBox error={cur.error || cat.error} />
        {!sel || cat.loading ? <Loading /> : <>
          <Card title={`${cur.data?.name || code}: screens`} action={<div className="row"><Button size="sm" icon={CheckCheck} onClick={() => setSel(new Set(all))}>Select all</Button><Button size="sm" onClick={() => setSel(new Set())}>Unselect all</Button><Button size="sm" variant="ghost" icon={RotateCcw} disabled={!dirty} onClick={() => setSel(new Set(cur.data.enabled))}>Undo</Button></div>}>
            <p className="muted small" style={{ marginTop: 0 }}>Switched-off screens disappear from the menu and their server routes are closed. The dashboard, students, classes, accounts and settings are always included. Existing data is never deleted.</p>
            {Object.entries(groups).map(([g, items]) => <div className="fs-group" key={g}><h4>{g} <span className="muted">({items.filter((f) => sel.has(f.key)).length}/{items.length})</span></h4>
              {items.map((f) => <label className={`fs-item ${sel.has(f.key) ? '' : 'off'}`} key={f.key}><Switch on={sel.has(f.key)} onChange={(v) => toggle(f.key, v)} label={f.label} /><div className="grow"><b>{f.label}</b><div className="small muted">{f.desc}</div></div></label>)}</div>)}
          </Card>
          <div className="row" style={{ position: 'sticky', bottom: 12 }}><Button variant="primary" icon={Save} loading={busy} disabled={!dirty} onClick={save}>Save changes</Button>{dirty && <span className="small muted">You have unsaved changes</span>}</div>
        </>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ costs */
const CATEGORIES = [['server', 'Server / hosting'], ['storage', 'Storage & backups'], ['sms', 'SMS'], ['email', 'E-mail'], ['face_service', 'Face recognition service'], ['support', 'Support'], ['development', 'Development'], ['other', 'Other']];
const catName = (c) => (CATEGORIES.find((x) => x[0] === c) || [0, cap(c)])[1];

function CostForm({ cost, schools, onClose, onSaved }) {
  const [f, setF] = useState(cost ? { ...cost, school_code: cost.school_code || 'shared', visible_to_school: !!cost.visible_to_school } : { school_code: '', expense_date: today(), category: 'server', description: '', amount: '', borne_by: 'vidyora', visible_to_school: true, split_equally: false });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return <FormModal title={cost ? 'Edit cost' : 'Add a cost'} onClose={onClose} onSubmit={async () => {
    const body = { school_code: f.split_equally ? undefined : f.school_code || 'shared', expense_date: f.expense_date, category: f.category, description: f.description, amount: Number(f.amount), borne_by: f.borne_by, visible_to_school: f.visible_to_school ? 1 : 0, split_equally: !cost && f.split_equally };
    if (cost) await api.put(`/platform/costs/${cost.id}`, body); else await api.post('/platform/costs', body); onSaved();
  }}>
    <div className="form-grid">
      <Select label="School" value={f.split_equally ? '' : f.school_code} onChange={set('school_code')} disabled={f.split_equally} placeholder="Choose" options={[{ value: 'shared', label: 'Shared / not assigned to a school' }, ...schools.map((s) => ({ value: s.code, label: s.name }))]} required={!f.split_equally} />
      <Select label="Category" value={f.category} onChange={set('category')} options={CATEGORIES.map(([v, l]) => ({ value: v, label: l }))} />
      <Input label="Amount *" type="number" min="0.01" step="0.01" value={f.amount} onChange={set('amount')} required /><Input label="Date" type="date" value={f.expense_date} onChange={set('expense_date')} required />
      <Select label="Paid by" value={f.borne_by} onChange={set('borne_by')} options={[{ value: 'vidyora', label: 'VIDYORA (our cost)' }, { value: 'school', label: 'The school pays' }]} />
      <label className="row small" style={{ alignSelf: 'end', paddingBottom: 10 }}><input type="checkbox" checked={f.visible_to_school} onChange={(e) => set('visible_to_school')(e.target.checked)} /> Show to the school's administrator</label>
      <Input full label="Details" value={f.description || ''} onChange={set('description')} placeholder="March hosting, 2,000 SMS pack" maxLength={300} />
      {!cost && <label className="row small full"><input type="checkbox" checked={f.split_equally} onChange={(e) => set('split_equally')(e.target.checked)} /> Split this amount equally between all active schools (for example one shared server)</label>}
    </div>
  </FormModal>;
}

function Costs() {
  const toast = useToast(); const [ask, node] = useConfirm();
  const schools = useFetch('/platform/schools'); const [fl, setFl] = useState({ school: '', category: '', borne_by: '', from: '', to: '' });
  const q = Object.entries(fl).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&'); const url = `/platform/costs${q ? `?${q}` : ''}`;
  const { data, loading, error, reload } = useFetch(url, [q]); const [edit, setEdit] = useState(null);
  const set = (k) => (v) => setFl((x) => ({ ...x, [k]: v }));
  const del = async (x) => { if (!(await ask({ title: 'Delete this cost entry?', message: `${catName(x.category)}, ${money(x.amount)}`, confirm: 'Delete', danger: true }))) return; try { await api.del(`/platform/costs/${x.id}`); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const t = data?.totals; const biggest = Math.max(1, ...(data?.by_school || []).map((s) => s.total));
  const list = schools.data?.rows || [];
  return <>
    <div className="row" style={{ marginBottom: 12 }}>
      <Select value={fl.school} onChange={set('school')} placeholder="All schools" options={[{ value: 'shared', label: 'Shared' }, ...list.map((s) => ({ value: s.code, label: s.name }))]} aria-label="School" />
      <Select value={fl.category} onChange={set('category')} placeholder="All categories" options={CATEGORIES.map(([v, l]) => ({ value: v, label: l }))} aria-label="Category" />
      <Select value={fl.borne_by} onChange={set('borne_by')} placeholder="Paid by anyone" options={[{ value: 'vidyora', label: 'VIDYORA' }, { value: 'school', label: 'School' }]} aria-label="Paid by" />
      <Input type="date" value={fl.from} onChange={set('from')} aria-label="From" /><Input type="date" value={fl.to} onChange={set('to')} aria-label="To" />
      <span className="grow" /><Button icon={Download} onClick={() => api.download(`/platform/costs?${q ? `${q}&` : ''}format=csv`, 'vidyora-costs.csv').catch((e) => toast(e.message, 'bad'))}>CSV</Button>
      <Button variant="primary" icon={Plus} onClick={() => setEdit({})}>Add cost</Button>
    </div>
    <ErrorBox error={error} retry={reload} />
    <div className="grid g3" style={{ marginBottom: 14 }}><Stat label="Borne by VIDYORA" value={money(t?.vidyora || 0)} tone="warn" sub="Our own spend" /><Stat label="Charged to schools" value={money(t?.school_pays || 0)} tone="ok" sub="Schools pay this" /><Stat label="Total running cost" value={money(t?.total || 0)} /></div>
    <Card title="Cost per school" className="mt">{loading && !data ? <Loading /> : (data?.by_school || []).length === 0 ? <p className="muted">No costs recorded yet. Use Add cost.</p> : <div className="stack">{data.by_school.map((s) => (
      <div key={s.school_code || 'shared'}><div className="row between"><b>{s.school}</b><span><span className="muted small">VIDYORA {money(s.vidyora)} · School {money(s.school_pays)} · </span><b>{money(s.total)}</b></span></div>
        <div className="mini-bar" style={{ width: `${Math.max(6, (s.total / biggest) * 100)}%` }}><i style={{ width: `${s.total ? (s.vidyora / s.total) * 100 : 0}%`, background: 'var(--warn)' }} /><i style={{ width: `${s.total ? (s.school_pays / s.total) * 100 : 0}%`, background: 'var(--ok)' }} /></div></div>))}
      <div className="legend"><span><i style={{ background: 'var(--warn)' }} />VIDYORA pays</span><span><i style={{ background: 'var(--ok)' }} />School pays</span></div></div>}</Card>
    <Card title="Entries" pad={false} className="mt"><Table loading={loading} rows={data?.rows} empty="No entries" columns={[
      { title: 'Date', render: (x) => fdate(x.expense_date) }, { title: 'School', render: (x) => x.school_name || <span className="muted">Shared</span> },
      { title: 'Item', render: (x) => <div><b>{catName(x.category)}</b>{x.description && <div className="muted small">{x.description}</div>}</div> },
      { title: 'Paid by', render: (x) => <Badge tone={x.borne_by === 'school' ? 'ok' : 'warn'}>{x.borne_by === 'school' ? 'School' : 'VIDYORA'}</Badge> }, { title: 'Seen by school', render: (x) => (x.visible_to_school ? 'Yes' : 'No') },
      { title: 'Amount', align: 'right', render: (x) => <b>{money(x.amount)}</b> },
      { title: '', render: (x) => <div className="row end" style={{ flexWrap: 'nowrap' }}><Button size="sm" variant="ghost" icon={Pencil} aria-label="Edit" onClick={() => setEdit(x)} /><Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete" onClick={() => del(x)} /></div> }]} /></Card>
    {edit && <CostForm cost={edit.id ? edit : null} schools={list} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); toast('Saved'); reload(); }} />}{node}
  </>;
}

/* ------------------------------------------------------------------ announcements */
const KIND = { flyer: ['Flyer (image)', ImageIcon], video: ['Short video', Film], notice: ['Important notice', Megaphone] };
const LIVE_TONE = { live: 'ok', expired: 'gray', withdrawn: 'bad' };

function videoSeconds(file) {
  return new Promise((resolve) => {
    const v = document.createElement('video'); const url = URL.createObjectURL(file); v.preload = 'metadata';
    const done = (n) => { URL.revokeObjectURL(url); resolve(n); };
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : 0); v.onerror = () => done(0); v.src = url;
  });
}

function NewBroadcast({ schools, limits, onClose, onSaved }) {
  const [f, setF] = useState({ kind: 'flyer', title: '', body: '', priority: 'normal', hours: '24', all: true, pick: [] }); const [file, setFile] = useState(null); const [secs, setSecs] = useState(0); const [err, setErr] = useState(''); const [prev, setPrev] = useState('');
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v })); const input = useRef(null);
  useEffect(() => { if (!file) { setPrev(''); return undefined; } const u = URL.createObjectURL(file); setPrev(u); return () => URL.revokeObjectURL(u); }, [file]);
  const choose = async (e) => {
    const x = e.target.files?.[0]; e.target.value = ''; setErr(''); if (!x) return;
    if (f.kind === 'flyer') { if (!/^image\/(png|jpeg|webp)$/.test(x.type)) return setErr('Choose a PNG, JPEG or WEBP image'); if (x.size > limits.flyer) return setErr('The flyer must be 3 MB or smaller'); setFile(x); return; }
    if (!/^video\/(mp4|webm)$/.test(x.type)) return setErr('Choose an MP4 or WEBM video'); if (x.size > limits.video) return setErr('The video must be 12 MB or smaller');
    const s = await videoSeconds(x); if (!s) return setErr('This video could not be read. Try another file.'); if (s > limits.max_video_seconds + 1) return setErr(`The video is ${Math.round(s)} seconds long. Keep it to ${limits.max_video_seconds} seconds or less.`);
    setSecs(s); setFile(x);
  };
  const submit = async () => {
    if (f.kind !== 'notice' && !file) throw new Error(f.kind === 'video' ? 'Choose the video' : 'Choose the flyer image');
    if (!f.all && !f.pick.length) throw new Error('Choose at least one school');
    const fd = new FormData(); fd.append('kind', f.kind); fd.append('title', f.title); fd.append('body', f.body); fd.append('priority', f.priority); fd.append('hours', f.hours); fd.append('schools', f.all ? 'all' : f.pick.join(','));
    if (f.kind !== 'notice') { fd.append('media', file); if (f.kind === 'video') fd.append('media_seconds', String(Math.round(secs))); }
    await api.upload('/platform/broadcasts', fd); onSaved();
  };
  return <FormModal title="New announcement" submitLabel="Publish" size="wide" onClose={onClose} onSubmit={submit}>
    <div className="stack">
      <div className="row">{Object.entries(KIND).map(([k, [l, I]]) => <button type="button" key={k} className={`chip ${f.kind === k ? 'on' : ''}`} onClick={() => { setF((x) => ({ ...x, kind: k, priority: k === 'notice' ? 'important' : x.priority })); setFile(null); setErr(''); }}><I size={14} />{l}</button>)}</div>
      {err && <Alert tone="bad">{err}</Alert>}
      <div className="form-grid">
        <Input full label="Title *" value={f.title} onChange={set('title')} required maxLength={120} />
        <Textarea full label={f.kind === 'notice' ? 'Notice *' : 'Message (optional)'} rows={3} value={f.body} onChange={set('body')} required={f.kind === 'notice'} maxLength={1500} />
        <Select label="Show for" value={f.hours} onChange={set('hours')} options={[['6', '6 hours'], ['12', '12 hours'], ['24', '24 hours (a day)'], ['48', '2 days'], ['72', '3 days']].map(([value, label]) => ({ value, label }))} />
        <Select label="Priority" value={f.priority} onChange={set('priority')} options={[{ value: 'normal', label: 'Normal' }, { value: 'important', label: 'Important (shown first)' }]} />
      </div>
      {f.kind !== 'notice' && <div className="drop">
        {prev ? (f.kind === 'video' ? <video src={prev} controls muted style={{ maxWidth: '100%', maxHeight: 220, borderRadius: 10 }} /> : <img src={prev} alt="Flyer preview" style={{ maxWidth: '100%', maxHeight: 260, borderRadius: 10 }} />) : <div className="muted">{f.kind === 'video' ? `MP4 or WEBM, up to ${limits.max_video_seconds} seconds and 12 MB` : 'PNG, JPEG or WEBP, up to 3 MB. Portrait or square flyers look best.'}</div>}
        <div style={{ marginTop: 10 }}><Button onClick={() => input.current?.click()}>{file ? 'Choose another file' : f.kind === 'video' ? 'Choose video' : 'Choose flyer'}</Button>{file && f.kind === 'video' && <span className="small muted"> · {Math.round(secs)} seconds</span>}</div>
        <input ref={input} type="file" hidden accept={f.kind === 'video' ? 'video/mp4,video/webm' : 'image/png,image/jpeg,image/webp'} onChange={choose} />
      </div>}
      <div><div className="small bold" style={{ marginBottom: 6 }}>Who sees it</div>
        <label className="row"><input type="radio" checked={f.all} onChange={() => set('all')(true)} /> Every school</label>
        <label className="row"><input type="radio" checked={!f.all} onChange={() => set('all')(false)} /> Selected schools</label>
        {!f.all && <div className="row" style={{ marginTop: 6 }}>{schools.map((s) => <button type="button" key={s.code} className={`chip ${f.pick.includes(s.code) ? 'on' : ''}`} onClick={() => set('pick')(f.pick.includes(s.code) ? f.pick.filter((c) => c !== s.code) : [...f.pick, s.code])}>{s.name}</button>)}</div>}
      </div>
    </div>
  </FormModal>;
}

function Announcements() {
  const toast = useToast(); const [ask, node] = useConfirm(); const schools = useFetch('/platform/schools'); const { data, loading, error, reload } = useFetch('/platform/broadcasts'); const [adding, setAdding] = useState(false);
  const withdraw = async (b) => { if (!(await ask({ title: 'Withdraw this announcement?', message: 'Schools stop seeing it straight away.', confirm: 'Withdraw', danger: true }))) return; try { await api.post(`/platform/broadcasts/${b.id}/withdraw`, {}); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const names = Object.fromEntries((schools.data?.rows || []).map((s) => [s.code, s.name]));
  return <>
    <div className="row" style={{ marginBottom: 12 }}><Alert>Everyone signed in to the chosen schools sees the announcement as a pop-up until it expires (24 hours by default). Each person closes it once.</Alert><span className="grow" /><Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>New announcement</Button></div>
    <ErrorBox error={error} retry={reload} />
    <Card pad={false}><Table loading={loading} rows={data?.rows} empty="Nothing has been shared yet" columns={[
      { title: 'Announcement', render: (b) => { const [l, I] = KIND[b.kind]; return <div className="row" style={{ flexWrap: 'nowrap' }}><I size={18} /><div><b>{b.title}</b>{b.priority === 'important' && <> <Badge tone="bad">important</Badge></>}<div className="muted small">{l}{b.media_seconds ? ` · ${b.media_seconds}s` : ''}</div></div></div>; } },
      { title: 'Schools', render: (b) => (b.schools === 'all' ? 'Every school' : b.schools.map((c) => names[c] || c).join(', ')) },
      { title: 'Status', render: (b) => <Badge tone={LIVE_TONE[b.status]}>{b.status}</Badge> }, { title: 'Ends', render: (b) => new Date(`${b.expires_at.replace(' ', 'T')}Z`).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) },
      { title: '', render: (b) => b.status === 'live' && <Button size="sm" variant="ghost" icon={Ban} onClick={() => withdraw(b)}>Withdraw</Button> }]} /></Card>
    {adding && <NewBroadcast schools={schools.data?.rows || []} limits={data?.limits || { flyer: 3145728, video: 12582912, max_video_seconds: 10 }} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); toast('Published'); reload(); }} />}{node}
  </>;
}

/* ------------------------------------------------------------------ website enquiries */
function Enquiries() {
  const toast = useToast(); const [status, setStatus] = useState('');
  const d = useFetch(`/platform/enquiries${status ? `?status=${status}` : ''}`, [status]);
  const set = async (id, st) => { try { await api.post(`/platform/enquiries/${id}`, { status: st }); d.reload(); } catch (e) { toast(e.message, 'bad'); } };
  const cols = [
    { title: 'Received', key: 'created_at', render: (r) => fdate(r.created_at), nowrap: true },
    { title: 'From', render: (r) => <div><b>{r.name}</b><div className="muted"><a href={`mailto:${r.email}`}>{r.email}</a>{r.phone ? ` · ${r.phone}` : ''}</div></div> },
    { title: 'About', render: (r) => <div><Badge>{r.topic}</Badge> {r.organisation || ''}<div className="muted">{[r.role, r.students].filter(Boolean).join(' · ')}</div></div> },
    { title: 'Message', render: (r) => <div style={{ maxWidth: 420, whiteSpace: 'pre-wrap' }}>{r.message}</div> },
    { title: 'Status', render: (r) => <select className="input" value={r.status} onChange={(e) => set(r.id, e.target.value)} aria-label="Status">{['new', 'contacted', 'closed', 'spam'].map((s) => <option key={s} value={s}>{cap(s)}</option>)}</select> },
  ];
  return <Card title={`Enquiries${d.data?.new_count ? ` (${d.data.new_count} new)` : ''}`} action={<Select value={status} onChange={setStatus} placeholder="All (no spam)" options={['new', 'contacted', 'closed', 'spam'].map((s) => ({ value: s, label: cap(s) }))} />} pad={false}>
    {d.error ? <ErrorBox error={d.error} /> : <Table columns={cols} rows={d.data?.rows} loading={d.loading && !d.data} empty="No enquiries yet" />}
  </Card>;
}

export default function Platform({ tab = 'features' }) {
  const nav = useNavigate(); const [t, s] = TITLES[tab];
  return <><PageHead title={t} sub={s} /><div style={{ marginBottom: 16 }}><Tabs value={tab} onChange={(id) => nav(PATHS[id])} tabs={[{ id: 'features', label: 'Screens' }, { id: 'costs', label: 'Costs' }, { id: 'announcements', label: 'Flyers & notices' }, { id: 'enquiries', label: 'Enquiries' }]} /></div>
    {tab === 'features' && <Features />}{tab === 'costs' && <Costs />}{tab === 'announcements' && <Announcements />}{tab === 'enquiries' && <Enquiries />}</>;
}
