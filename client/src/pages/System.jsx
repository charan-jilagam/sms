import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ImagePlus, Plus, Pencil, Trash2, Play, Clock, Download, DatabaseBackup, CheckCircle2, XCircle, Star, Mail, MessageSquare } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch } from '../lib/hooks.js';
import { Alert, Badge, Button, Card, Empty, FormModal, Input, Loading, PageHead, Select, SearchBox, StatusBadge, Table, Tabs, useConfirm, useToast } from '../components/ui.jsx';
import { IdCard } from './StudentDetail.jsx';
import { fdatetime, fdate, ago, cap, money } from '../lib/format.js';

/* ---------- ID templates ---------- */
function Templates() {
  const toast = useToast(); const [ask, node] = useConfirm(); const { data, loading, reload } = useFetch('/system/id-templates'); const students = useFetch('/students?limit=1'); const sid = students.data?.rows?.[0]?.id;
  const [f, setF] = useState(null); const [sel, setSel] = useState(null); const cur = data?.rows?.find((t) => t.id === sel) || data?.rows?.[0];
  const prev = useFetch(sid && cur ? `/students/${sid}/idcard?template_id=${cur.id}` : null, [sid, cur?.id, cur?.primary_color, cur?.orientation, cur?.footer_text]);
  const blank = { name: '', orientation: 'portrait', primary_color: '#4f46e5', accent_color: '#f59e0b', show_blood_group: 1, show_address: 0, show_guardian: 1, footer_text: '', is_default: 0 };
  return <><div className="grid" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.1fr)', alignItems: 'start' }}>
    <Card title="Templates" action={<Button variant="primary" icon={Plus} onClick={() => setF(blank)}>New template</Button>} pad={false}>{loading ? <Loading /> : <Table rows={data.rows} onRowClick={(t) => setSel(t.id)} columns={[{ title: 'Name', render: (t) => <div className="row"><span style={{ width: 16, height: 16, borderRadius: 5, background: t.primary_color, display: 'inline-block' }} /><b>{t.name}</b>{t.is_default ? <Badge tone="ok"><Star size={11} /> Default</Badge> : null}</div> }, { title: 'Layout', render: (t) => cap(t.orientation) },
      { title: '', render: (t) => <div className="row end">{!t.is_default && <Button size="sm" onClick={(e) => { e.stopPropagation(); api.put(`/system/id-templates/${t.id}`, { is_default: 1 }).then(() => { reload(); toast('Default template changed'); }); }}>Make default</Button>}<Button size="sm" icon={Pencil} onClick={(e) => { e.stopPropagation(); setF(t); }} /><Button size="sm" variant="danger" icon={Trash2} onClick={async (e) => { e.stopPropagation(); if (await ask({ message: `Delete "${t.name}"?`, danger: true, confirm: 'Delete' })) { try { await api.del(`/system/id-templates/${t.id}`); reload(); } catch (er) { toast(er.message, 'bad'); } } }} /></div> }]} />}</Card>
    <Card title="Preview">{prev.data ? <div style={{ display: 'flex', justifyContent: 'center' }}><IdCard data={prev.data} /></div> : <Empty title="Add a student to preview" />}</Card></div>
    {f && <FormModal title={f.id ? 'Edit template' : 'New template'} onClose={() => setF(null)} onSubmit={async () => { f.id ? await api.put(`/system/id-templates/${f.id}`, f) : await api.post('/system/id-templates', f); setF(null); reload(); toast('Saved'); }}>
      <div className="form-grid"><Input full label="Template name *" value={f.name} onChange={(v) => setF({ ...f, name: v })} required /><Select label="Layout" value={f.orientation} onChange={(v) => setF({ ...f, orientation: v })} options={['portrait', 'landscape']} /><div /><div className="field"><label>Primary colour</label><input type="color" className="input" value={f.primary_color} onChange={(e) => setF({ ...f, primary_color: e.target.value })} /></div><div className="field"><label>Accent colour</label><input type="color" className="input" value={f.accent_color} onChange={(e) => setF({ ...f, accent_color: e.target.value })} /></div>
        <Input full label="Footer text" value={f.footer_text || ''} onChange={(v) => setF({ ...f, footer_text: v })} placeholder="If found, please return to school office" />
        {[['show_blood_group', 'Show blood group'], ['show_address', 'Show address'], ['show_guardian', 'Show guardian name'], ['is_default', 'Use as default']].map(([k, l]) => <label key={k} className="row"><input type="checkbox" checked={!!f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked ? 1 : 0 })} /> {l}</label>)}</div></FormModal>}{node}</>;
}

/* ---------- cron jobs ---------- */
function Jobs() {
  const toast = useToast(); const { data, loading, reload } = useFetch('/system/jobs'); const [busy, setBusy] = useState('');
  const run = async (n) => { setBusy(n); try { const r = await api.post(`/system/jobs/${n}/run`); toast(r.message || 'Job finished'); reload(); } catch (e) { toast(e.message, 'bad'); } setBusy(''); };
  return <div className="stack">{data && !data.cron_enabled && <Alert>The automatic scheduler is off. Every job can still be run manually here. To run them on a timer, set <code>ENABLE_CRON=1</code> in <code>server/.env</code> and restart.</Alert>}
    {loading ? <Loading /> : <div className="grid g2">{data?.rows.map((j) => <Card key={j.name}><div className="row between"><div><b style={{ fontSize: 16 }}>{j.title}</b><div className="muted small mono">{j.name} · cron {j.schedule}</div></div>{j.last_run ? <StatusBadge status={j.last_run.status === 'ok' ? 'success' : j.last_run.status} label={cap(j.last_run.status)} /> : <Badge>Never run</Badge>}</div>
      <p className="muted" style={{ margin: '10px 0' }}>{j.description}</p>{j.last_run && <div className="small"><Clock size={12} /> {ago(j.last_run.finished_at || j.last_run.started_at)} · {j.last_run.message}</div>}
      {j.runs.length > 1 && <div className="row" style={{ gap: 4, marginTop: 10 }}>{j.runs.map((r, i) => <span key={i} title={`${fdatetime(r.started_at)}: ${r.message || r.status}`} className={`dot-step ${r.status === 'ok' ? 'on' : 'bad'}`} />)}</div>}
      <div style={{ marginTop: 12 }}><Button size="sm" icon={Play} loading={busy === j.name} onClick={() => run(j.name)}>Run now</Button></div></Card>)}</div>}</div>;
}

/* ---------- audit ---------- */
function Audit() {
  const [q, setQ] = useState(''); const [page, setPage] = useState(0); const { data, loading } = useFetch(`/system/audit?limit=50&offset=${page * 50}${q ? `&q=${encodeURIComponent(q)}` : ''}`, [q, page]);
  return <Card title="Audit trail" action={<div style={{ width: 260 }}><SearchBox value={q} onChange={(v) => { setQ(v); setPage(0); }} placeholder="Action, user, entity…" /></div>} pad={false}>
    <Alert>The audit log is append-only. Database triggers block edits and deletes, even for administrators.</Alert>
    <Table loading={loading} rows={data?.rows} empty="No entries" columns={[{ title: 'When', render: (a) => <span className="mono small">{fdatetime(a.created_at)}</span> }, { title: 'Who', render: (a) => a.user_name || 'System' }, { title: 'Action', render: (a) => <Badge>{a.action}</Badge> }, { title: 'Entity', render: (a) => a.entity ? `${a.entity}${a.entity_id ? ` #${a.entity_id}` : ''}` : '-' }, { title: 'Details', render: (a) => <span className="muted small mono">{a.details || ''}</span> }]} />
    {data && <div className="row between" style={{ padding: 14 }}><span className="muted small">{data.total} entries</span><div className="row"><Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" disabled={(page + 1) * 50 >= data.total} onClick={() => setPage(page + 1)}>Next</Button></div></div>}</Card>;
}

/* ---------- settings ---------- */
function Settings() {
  const { reloadSettings } = useAuth(); const toast = useToast(); const { data, loading, reload } = useFetch('/system/settings'); const [f, setF] = useState(null); const [busy, setBusy] = useState(false); const [ver, setVer] = useState(0); const v = f || data || {}; const set = (k) => (x) => setF({ ...v, [k]: x });
  const logo = async (e) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
    try { const fd = new FormData(); fd.append('logo', file); await api.upload('/system/logo', fd); await reloadSettings(); setVer((n) => n + 1); reload(); toast('Logo saved. It now appears on receipts, ID cards, reports and letters'); } catch (er) { toast(er.message, 'bad'); }
  };
  const dropLogo = async () => { try { await api.del('/system/logo'); await reloadSettings(); setVer((n) => n + 1); reload(); toast('Logo removed'); } catch (er) { toast(er.message, 'bad'); } };
  if (loading) return <Loading />;
  const save = async (e) => { e.preventDefault(); setBusy(true); try { const body = Object.fromEntries(Object.entries(v).filter(([k]) => !['logo_url', 'school_code'].includes(k))); await api.put('/system/settings', body); await reloadSettings(); setF(null); toast('Settings saved'); } catch (er) { toast(er.message, 'bad'); } finally { setBusy(false); } };
  return <div className="stack">
    <Card title="School logo">
      <div className="row" style={{ gap: 18, alignItems: 'center' }}>
        <div className="logo-box">{data?.logo_url ? <img src={`${data.logo_url}${data.logo_url.includes('?') ? '&' : '?'}v=${ver}`} alt="School logo" /> : <span className="muted small">No logo yet</span>}</div>
        <div className="stack" style={{ gap: 8 }}>
          <p className="muted small" style={{ margin: 0 }}>Shown on the sign-in page, ID cards, fee receipts, reports, attendance sheets, question papers and letters. PNG, JPEG or WEBP up to 2 MB, square works best.</p>
          <div className="row"><label className="btn btn-primary"><ImagePlus size={16} /> {data?.logo_url ? 'Replace logo' : 'Upload logo'}<input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={logo} /></label>{data?.logo_url && <Button variant="danger" onClick={dropLogo}>Remove</Button>}</div>
          <div className="small muted">School code for sign-in: <b className="mono">{data?.school_code}</b></div>
        </div>
      </div>
    </Card>
    <Card title="School profile and fees"><form onSubmit={save}>
      <div className="form-grid"><Input full label="School name" value={v.school_name || ''} onChange={set('school_name')} required /><Input full label="Tagline" value={v.school_tagline || ''} onChange={set('school_tagline')} /><Input full label="Address" value={v.school_address || ''} onChange={set('school_address')} />
        <Input label="Phone" value={v.school_phone || ''} onChange={set('school_phone')} /><Input label="E-mail" type="email" value={v.school_email || ''} onChange={set('school_email')} /><Input label="Principal" value={v.principal_name || ''} onChange={set('principal_name')} /><Input label="Registration no." value={v.registration_no || ''} onChange={set('registration_no')} />
        <Input label="Website" value={v.website || ''} onChange={set('website')} /><Input label="Brand colour" type="color" value={v.brand_color || '#4f46e5'} onChange={set('brand_color')} />
        <Input label="Academic year" value={v.academic_year || ''} onChange={set('academic_year')} placeholder="2026-27" /><Select label="Currency" value={v.currency || 'INR'} onChange={set('currency')} options={['INR', 'USD', 'EUR', 'GBP', 'AED', 'BDT']} />
        <Input label="Time zone" value={v.timezone || ''} onChange={set('timezone')} placeholder="Asia/Kolkata" hint="Used for staff check-in times and late alerts" />
        <Input label="Late fee % (per overdue invoice)" type="number" value={v.late_fee_percent || ''} onChange={set('late_fee_percent')} hint="Applied once by the late-fee job" /><Input label="Fee reminder days before due" type="number" value={v.reminder_days_before || ''} onChange={set('reminder_days_before')} /><Input label="Fiscal year starts in month (1-12)" type="number" min="1" max="12" value={v.fiscal_start_month || ''} onChange={set('fiscal_start_month')} /></div>
      <div style={{ marginTop: 16 }}><Button variant="primary" type="submit" loading={busy}>Save settings</Button></div></form></Card>
  </div>;
}

/* ---------- backups & outbox ---------- */
function Backups() {
  const toast = useToast(); const { data, loading, reload } = useFetch('/system/backups'); const [busy, setBusy] = useState(false); const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
  return <Card title="Database backups" action={<Button variant="primary" icon={DatabaseBackup} loading={busy} onClick={async () => { setBusy(true); try { await api.post('/system/backups'); toast('Backup created'); reload(); } catch (e) { toast(e.message, 'bad'); } setBusy(false); }}>Back up now</Button>} pad={false}>
    <Alert>A consistent online backup runs every night (SQLite backup API; no downtime). Old backups are pruned automatically.</Alert>
    <Table loading={loading} rows={(data?.rows || []).map((b) => ({ ...b, id: b.name }))} empty="No backups yet" columns={[{ title: 'File', render: (b) => <span className="mono">{b.name}</span> }, { title: 'Size', render: (b) => kb(b.size) }, { title: '', render: (b) => <Button size="sm" icon={Download} onClick={() => api.download(`/system/backups/${b.name}`, b.name).catch((e) => toast(e.message, 'bad'))}>Download</Button> }]} /></Card>;
}
function Outbox() {
  const toast = useToast(); const { data, loading, reload } = useFetch('/system/outbox'); const ch = useFetch('/system/channels'); const [busy, setBusy] = useState(false);
  return <Card title="Message outbox (SMS & e-mail)" action={<Button loading={busy} onClick={async () => { setBusy(true); try { const r = await api.post('/system/outbox/flush'); toast(`Sent ${r.sent}, failed ${r.failed}, not configured ${r.logged}`); reload(); } catch (e) { toast(e.message, 'bad'); } setBusy(false); }}>Send queued now</Button>} pad={false}>
    <Alert tone={ch.data?.email && ch.data?.sms ? 'ok' : 'warn'}>E-mail (Brevo): <b>{ch.data?.email ? 'connected' : 'not configured'}</b> · SMS (TextBee): <b>{ch.data?.sms ? 'connected' : 'not configured (needs TEXTBEE_API_KEY and TEXTBEE_DEVICE_ID)'}</b> · Payments: <b>{ch.data?.payments}</b>. Channels that are not configured only log the message here.</Alert>
    <Table loading={loading} rows={data?.rows} empty="No messages yet" columns={[{ title: '', render: (m) => m.channel === 'sms' ? <MessageSquare size={16} /> : <Mail size={16} /> }, { title: 'To', key: 'to_addr' }, { title: 'Message', render: (m) => <div>{m.subject && <b>{m.subject}</b>}<div className="muted small">{m.body}</div></div> }, { title: 'When', render: (m) => ago(m.created_at) }, { title: 'Status', render: (m) => <StatusBadge status={m.status} /> }]} /></Card>;
}

/* ---------- what VIDYORA has recorded against this school ---------- */
function Charges() {
  const { data, loading } = useFetch('/system/platform-charges');
  if (loading) return <Loading />;
  const t = data.totals;
  return <div className="stack">
    <div className="grid g3"><Card><div className="muted small">Paid by the school</div><b style={{ fontSize: 26 }}>{money(t.school_pays)}</b></Card><Card><div className="muted small">Covered by VIDYORA</div><b style={{ fontSize: 26 }}>{money(t.vidyora_covers)}</b></Card><Card><div className="muted small">Total running cost</div><b style={{ fontSize: 26 }}>{money(t.total)}</b></Card></div>
    <Card title="Entries" pad={false}><Table rows={data.rows} empty="Nothing has been recorded for your school yet" columns={[{ title: 'Date', render: (x) => fdate(x.expense_date) }, { title: 'Item', render: (x) => <div><b>{cap(x.category)}</b>{x.description && <div className="muted small">{x.description}</div>}</div> }, { title: 'Paid by', render: (x) => <Badge tone={x.borne_by === 'school' ? 'warn' : 'ok'}>{x.borne_by === 'school' ? 'School' : 'VIDYORA'}</Badge> }, { title: 'Amount', render: (x) => money(x.amount) }]} /></Card>
  </div>;
}

const TITLES = { charges: ['Platform charges', 'What the server, messages and services cost for your school, and who pays'], backups: ['Database backups', 'Nightly and on-demand copies of the school database'], outbox: ['Message outbox', 'SMS and e-mail queued by the system'], templates: ['ID card templates', 'Design the student ID card'], jobs: ['Scheduled jobs', 'Automations that run on a timer (cron)'], audit: ['Audit trail', 'Who did what, and when'], settings: ['Settings', 'School profile, fee rules and fiscal year'] };
// The tab is the page address, so the sidebar links, the tab bar and the browser's back button always agree.
const PATHS = { settings: '/settings', templates: '/id-templates', jobs: '/jobs', audit: '/audit', backups: '/backups', outbox: '/outbox', charges: '/platform-charges' };
export default function System({ tab = 'settings' }) {
  const nav = useNavigate(); const [t, s] = TITLES[tab] || TITLES.settings;
  const tabs = [{ id: 'settings', label: 'Settings' }, { id: 'templates', label: 'ID templates' }, { id: 'jobs', label: 'Scheduled jobs' }, { id: 'audit', label: 'Audit trail' }, { id: 'backups', label: 'Backups' }, { id: 'outbox', label: 'Outbox' }, { id: 'charges', label: 'Platform charges' }];
  return <><PageHead title={t || 'System'} sub={s} /><div style={{ marginBottom: 16 }}><Tabs value={tab} onChange={(id) => nav(PATHS[id] || '/settings')} tabs={tabs} /></div>{tab === 'templates' && <Templates />}{tab === 'jobs' && <Jobs />}{tab === 'audit' && <Audit />}{tab === 'settings' && <Settings />}{tab === 'backups' && <Backups />}{tab === 'outbox' && <Outbox />}{tab === 'charges' && <Charges />}</>;
}
