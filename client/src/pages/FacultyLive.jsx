import { useState } from 'react';
import { MapPinned, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useFetch, useInterval } from '../lib/hooks.js';
import { clock, hm } from '../lib/format.js';
import { Alert, Badge, Button, Card, ErrorBox, Loading, PageHead, Select, Stat } from '../components/ui.jsx';
import RouteMap from '../components/RouteMap.jsx';

const STATE = { in: ['ok', 'Inside'], out: ['info', 'Left'], not_in: ['warn', 'Not in yet'], on_leave: ['gray', 'On leave'], off: ['gray', 'Day off'] };

/** Faculty live view: who is on campus right now, on an OpenStreetMap map of the school with its geofence. */
export default function FacultyLive() {
  const [t, setT] = useState('teacher'); const { data, loading, error, reload } = useFetch(`/hr/live?type=${t}`, [t]); useInterval(reload, 20000);
  if (loading && !data) return <Loading />;
  const rows = data?.rows || []; const s = data?.summary || {}; const campus = data?.campus && data.campus.lat != null ? { lat: data.campus.lat, lng: data.campus.lng, radius_m: data.campus.radius_m, label: 'School campus' } : null;
  const points = rows.filter((r) => r.last_punch?.lat != null && ['in', 'out'].includes(r.state)).map((r) => ({ lat: r.last_punch.lat, lng: r.last_punch.lng, label: `${r.name}: ${r.last_punch.kind === 'in' ? 'in' : 'out'} ${clock(r.last_punch.at)}`, tone: r.last_punch.outside_campus ? 'bad' : r.state === 'in' ? 'ok' : 'info' }));
  return (
    <>
      <PageHead title="Faculty live view" sub={data ? `As of ${clock(data.at)} · updates every 20 seconds` : ''}>
        <Select value={t} onChange={setT} options={[{ value: 'teacher', label: 'Teaching staff' }, { value: 'all', label: 'All staff' }]} aria-label="Staff group" /><Button icon={RefreshCw} onClick={reload} aria-label="Refresh" />
      </PageHead>
      <ErrorBox error={error} retry={reload} />
      <div className="grid g4" style={{ margin: '14px 0' }}><Stat label="On campus" value={s.in ?? 0} tone="ok" sub={`of ${s.total ?? 0}`} /><Stat label="Left for the day" value={s.out ?? 0} /><Stat label="Not in yet" value={s.not_in ?? 0} tone="warn" /><Stat label="Late today" value={s.late ?? 0} tone="bad" sub={`${s.on_leave ?? 0} on leave`} /></div>
      {!campus && <Alert tone="warn"><MapPinned size={15} style={{ verticalAlign: -2 }} /> The campus location is not set, so the map is empty. Set it under <Link to="/staff-attendance">Staff attendance, Face attendance setup</Link>.</Alert>}
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr)', alignItems: 'start', marginTop: 12 }}>
        <Card title="Campus map"><RouteMap campus={campus} points={points} height={440} /><p className="muted small" style={{ margin: '8px 0 0' }}>Dots show where each person last punched: green inside, blue left, red outside the campus circle. Face punches from a wall tablet carry no location.</p></Card>
        <Card title="Faculty" pad={false}><div className="live-list">{rows.map((r) => <div key={r.employee_id} className="live-row"><i className={`state-dot ${r.state === 'not_in' && r.not_in_yet_late ? 'late' : r.state}`} />
          <div className="grow"><b>{r.name}</b><div className="muted small">{r.state === 'not_in' && r.not_in_yet_late ? 'Late, not in yet' : STATE[r.state][1]}{r.first_in ? ` · in ${clock(r.first_in)}` : ''}{r.state === 'in' || r.state === 'out' ? ` · ${hm(r.worked_minutes)}` : ''}</div></div>
          {r.is_late && <Badge tone="bad">{r.late_minutes} min late</Badge>}{r.last_punch?.outside_campus && <Badge tone="warn">outside</Badge>}</div>)}{!rows.length && <p className="muted" style={{ padding: 16 }}>No staff found.</p>}</div></Card>
      </div>
    </>
  );
}
