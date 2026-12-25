import { useState } from 'react';
import { Plus, Pencil, Trash2, MapPin } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch } from '../lib/hooks.js';
import { Alert, Badge, Button, Card, ErrorBox, FormModal, Input, Loading, PageHead, Table, useConfirm, useToast } from '../components/ui.jsx';
import RouteMap from '../components/RouteMap.jsx';

const EMPTY = { code: '', name: '', address: '', phone: '', email: '', principal_name: '', lat: '', lng: '', geofence_m: 150 };

/** Branches (campuses) of this school. Each branch has its own classes, students, staff and fees; the school logo is shared. */
export default function Branches() {
  const { user, reloadBranches } = useAuth(); const toast = useToast(); const [confirm, confirmNode] = useConfirm();
  const { data, loading, error, reload } = useFetch('/branches?all=1');
  const [edit, setEdit] = useState(null); const [f, setF] = useState(EMPTY);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const open = (b) => { setEdit(b || {}); setF(b ? { ...EMPTY, ...Object.fromEntries(Object.entries(b).filter(([k]) => k in EMPTY).map(([k, v]) => [k, v ?? ''])) } : EMPTY); };
  const save = async () => {
    const body = { ...f, code: f.code.trim(), lat: f.lat === '' ? null : Number(f.lat), lng: f.lng === '' ? null : Number(f.lng), geofence_m: Number(f.geofence_m) };
    if (edit?.id) await api.put(`/branches/${edit.id}`, body); else await api.post('/branches', body);
    setEdit(null); toast('Branch saved'); reload(); reloadBranches();
  };
  const remove = async (b) => {
    if (!(await confirm({ title: `Delete ${b.name}?`, message: 'Only a branch with no students, staff or classes can be deleted.', confirm: 'Delete', danger: true }))) return;
    try { await api.del(`/branches/${b.id}`); toast('Branch deleted'); reload(); reloadBranches(); } catch (e) { toast(e.message, 'bad'); }
  };
  const toggle = async (b) => { try { await api.put(`/branches/${b.id}`, { status: b.status === 'active' ? 'inactive' : 'active' }); reload(); reloadBranches(); } catch (e) { toast(e.message, 'bad'); } };
  if (loading && !data) return <Loading />;
  const rows = data?.rows || []; const schoolWide = user.role === 'admin' && !user.branch_id;
  const pts = rows.filter((b) => b.lat != null && b.lng != null).map((b) => ({ lat: b.lat, lng: b.lng, label: b.name, tone: b.status === 'active' ? 'ok' : 'warn' }));
  return (
    <>
      <PageHead title="Branches" sub="Campuses of this school. Use the branch switcher at the top to work on one branch or on all of them.">{schoolWide && <Button variant="primary" icon={Plus} onClick={() => open()}>Add branch</Button>}</PageHead>
      <ErrorBox error={error} retry={reload} />
      {!schoolWide && <Alert>Only a school-wide administrator can add or change branches.</Alert>}
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)', alignItems: 'start', marginTop: 14 }}>
        <Card pad={false}><Table rows={rows} columns={[
          { title: 'Branch', render: (b) => <div><b>{b.name}</b> {b.is_main ? <Badge tone="info">Main</Badge> : null}<div className="muted small">{b.code}{b.principal_name ? ` · ${b.principal_name}` : ''}</div></div> },
          { title: 'Students', align: 'right', render: (b) => b.students ?? 0 }, { title: 'Staff', align: 'right', render: (b) => b.staff ?? 0 },
          { title: 'Status', render: (b) => <Badge tone={b.status === 'active' ? 'ok' : 'gray'}>{b.status}</Badge> },
          { title: '', render: (b) => schoolWide && <div className="row end" style={{ flexWrap: 'nowrap' }}>
            <Button size="sm" variant="ghost" icon={Pencil} onClick={() => open(b)} aria-label="Edit" />
            {!b.is_main && <Button size="sm" variant="ghost" onClick={() => toggle(b)}>{b.status === 'active' ? 'Close' : 'Reopen'}</Button>}
            {!b.is_main && <Button size="sm" variant="ghost" icon={Trash2} onClick={() => remove(b)} aria-label="Delete" />}</div> },
        ]} /></Card>
        <Card title="Where they are"><RouteMap points={pts} height={300} />{!pts.length && <p className="muted small" style={{ marginTop: 8 }}><MapPin size={13} /> Add latitude and longitude to a branch to see it here.</p>}</Card>
      </div>
      {edit && <FormModal title={edit.id ? `Edit ${edit.name}` : 'Add a branch'} onClose={() => setEdit(null)} onSubmit={save}>
        <div className="form-grid">
          <Input label="Branch name" value={f.name} onChange={set('name')} required full />
          <Input label="Code" hint="Letters, digits, dashes" value={f.code} onChange={(v) => set('code')(v.toUpperCase())} required />
          <Input label="Principal / head" value={f.principal_name} onChange={set('principal_name')} />
          <Input label="Phone" value={f.phone} onChange={set('phone')} /><Input label="E-mail" type="email" value={f.email} onChange={set('email')} />
          <Input label="Address" value={f.address} onChange={set('address')} full />
          <Input label="Latitude" type="number" step="any" value={f.lat} onChange={set('lat')} hint="Right-click the spot on openstreetmap.org and choose Show address" />
          <Input label="Longitude" type="number" step="any" value={f.lng} onChange={set('lng')} />
          <Input label="Geofence radius (metres)" type="number" value={f.geofence_m} onChange={set('geofence_m')} hint="Used for staff face punches" />
        </div>
      </FormModal>}
      {confirmNode}
    </>
  );
}
