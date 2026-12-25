import { useState } from 'react';
import { ToggleRight, Building2, Plus, LogIn, KeyRound, PauseCircle, PlayCircle, Users, Wallet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch } from '../lib/hooks.js';
import { money, num } from '../lib/format.js';
import { Alert, Badge, Button, Card, ErrorBox, FormModal, Input, Loading, PageHead, Stat, Table, useConfirm, useToast } from '../components/ui.jsx';

/** Group owner console: every school of the group, with sign-in as its administrator. */
export default function Schools() {
  const nav = useNavigate(); const { enterSchool } = useAuth(); const toast = useToast(); const [confirm, confirmNode] = useConfirm();
  const { data, loading, error, reload } = useFetch('/platform/schools');
  const [adding, setAdding] = useState(false); const [f, setF] = useState({ code: '', name: '', admin_name: '', admin_email: '', admin_password: '', phone: '', address: '' }); const [made, setMade] = useState(null);
  const [reset, setReset] = useState(null);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const create = async () => { const r = await api.post('/platform/schools', { ...f, code: f.code.trim().toLowerCase() }); setAdding(false); setMade(r); reload(); };
  const enter = async (s) => { try { await enterSchool(s.code); } catch (e) { toast(e.message, 'bad'); } };
  const toggle = async (s) => {
    const next = s.status === 'active' ? 'suspended' : 'active';
    if (next === 'suspended' && !(await confirm({ title: `Suspend ${s.name}?`, message: 'People of this school will not be able to sign in until you activate it again. No data is deleted.', confirm: 'Suspend', danger: true }))) return;
    try { await api.put(`/platform/schools/${s.code}`, { status: next }); toast(next === 'active' ? 'School activated' : 'School suspended'); reload(); } catch (e) { toast(e.message, 'bad'); }
  };
  const resetAdmin = async (s) => {
    if (!(await confirm({ title: 'Reset administrator password?', message: `A new temporary password is created for the administrator of ${s.name}. The old password stops working.`, confirm: 'Reset' }))) return;
    try { setReset({ school: s.name, ...(await api.post(`/platform/schools/${s.code}/reset-admin`, {})) }); } catch (e) { toast(e.message, 'bad'); }
  };
  if (loading && !data) return <Loading />;
  const t = data?.totals || {};
  return (
    <>
      <PageHead title="All schools" sub="Every school in the group has its own database, logo, branches and users."><Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add school</Button></PageHead>
      <ErrorBox error={error} retry={reload} />
      {made && <Alert tone="ok"><b>{made.name || made.code} is ready.</b> Administrator sign-in: <b>{made.admin_login}</b> with temporary password <b className="mono">{made.temp_password}</b>. Copy it now, it is shown only once. School code to sign in: <b>{made.code}</b>.</Alert>}
      {reset && <Alert tone="ok">New password for <b>{reset.school}</b> ({reset.login}): <b className="mono">{reset.temp_password}</b>. Shown only once.</Alert>}
      <div className="grid g4" style={{ margin: '14px 0' }}>
        <Stat icon={Building2} label="Schools" value={num(t.schools)} /><Stat icon={Users} label="Students" value={num(t.students)} />
        <Stat icon={Users} label="Staff" value={num(t.staff)} /><Stat icon={Wallet} label="Collected this month" value={money(t.collected_month)} sub={`${money(t.outstanding)} outstanding`} />
      </div>
      <Card pad={false}>
        <Table rows={data?.rows} rowKey="code" columns={[
          { title: 'School', render: (s) => <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>{s.logo_url ? <img src={s.logo_url} alt="" className="brand-img sm" /> : <div className="brand-logo sm"><Building2 size={16} color="#fff" /></div>}<div><b>{s.name}</b><div className="muted small">code: {s.code}</div></div></div> },
          { title: 'Status', render: (s) => <Badge tone={s.status === 'active' ? 'ok' : 'bad'}>{s.status}</Badge> },
          { title: 'Screens', render: (s) => <button className="chip" onClick={() => nav(`/features?school=${s.code}`)} title="Choose which screens this school sees"><ToggleRight size={14} />{s.features_on}/{s.features_total}</button> },
          { title: 'Branches', align: 'right', render: (s) => s.branches ?? '-' }, { title: 'Students', align: 'right', render: (s) => s.students ?? '-' }, { title: 'Staff', align: 'right', render: (s) => s.staff ?? '-' },
          { title: 'This month', align: 'right', render: (s) => (s.status === 'active' ? money(s.collected_month) : '-') }, { title: 'Outstanding', align: 'right', render: (s) => (s.status === 'active' ? money(s.outstanding) : '-') },
          { title: '', render: (s) => <div className="row end" style={{ flexWrap: 'nowrap' }}>
            {s.status === 'active' && <Button size="sm" icon={LogIn} onClick={() => enter(s)}>Open</Button>}
            {s.status === 'active' && <Button size="sm" variant="ghost" icon={KeyRound} onClick={() => resetAdmin(s)} title="Reset administrator password" aria-label="Reset administrator password" />}
            <Button size="sm" variant="ghost" icon={s.status === 'active' ? PauseCircle : PlayCircle} onClick={() => toggle(s)} title={s.status === 'active' ? 'Suspend' : 'Activate'} aria-label={s.status === 'active' ? 'Suspend' : 'Activate'} /></div> },
        ]} />
      </Card>
      {adding && <FormModal title="Add a school" submitLabel="Create school" onClose={() => setAdding(false)} onSubmit={create}>
        <div className="form-grid">
          <Input label="School name" value={f.name} onChange={set('name')} required full />
          <Input label="School code" hint="Short, lowercase, used to sign in (for example bsem)" value={f.code} onChange={(v) => set('code')(v.toLowerCase())} pattern="[a-z0-9][a-z0-9-]{1,29}" required />
          <Input label="Phone" value={f.phone} onChange={set('phone')} />
          <Input label="Administrator name" value={f.admin_name} onChange={set('admin_name')} />
          <Input label="Administrator e-mail" type="email" value={f.admin_email} onChange={set('admin_email')} required />
          <Input label="First password" hint="Leave empty to generate one" type="text" value={f.admin_password} onChange={set('admin_password')} minLength={8} />
          <Input label="Address" value={f.address} onChange={set('address')} full />
        </div>
      </FormModal>}
      {confirmNode}
    </>
  );
}
