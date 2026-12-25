import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Eye, Plus, Printer, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, useLocalState, usePageTab } from '../lib/hooks.js';
import { addDays, cap, fdate } from '../lib/format.js';
import { Alert, Badge, Button, Card, Empty, ErrorBox, FormModal, Input, Loading, Modal, PageHead, Progress, Select, Stat, Table, Tabs, Textarea, useConfirm, useToast } from '../components/ui.jsx';
import { BrandHead, PrintModal } from '../components/brand.jsx';

const STATUS = [{ value: 'planned', label: 'Planned' }, { value: 'in_progress', label: 'In progress' }, { value: 'completed', label: 'Completed' }, { value: 'skipped', label: 'Skipped' }];
const TONE = { planned: 'gray', in_progress: 'warn', completed: 'ok', skipped: 'bad' };
const DAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const mondayOf = (d) => { const x = new Date(`${d}T00:00:00Z`); return addDays(d, -((x.getUTCDay() + 6) % 7)); };

/** One period of the week: create, edit or delete the plan. */
function PlanForm({ cell, date, classId, onClose, onSaved }) {
  const p = cell.plan || {}; const toast = useToast(); const [ask, node] = useConfirm();
  const [f, setF] = useState({ topic: p.topic || '', objectives: p.objectives || '', activities: p.activities || '', resources: p.resources || '', assessment: p.assessment || '', homework: p.homework || '', status: p.status || 'planned', remarks: p.remarks || '' });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const remove = async () => { if (!(await ask({ title: 'Remove this plan?', message: `${cell.slot.subject} on ${fdate(date)}`, confirm: 'Remove', danger: true }))) return; try { await api.del(`/lessons/${p.id}`); onSaved('Lesson plan removed'); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <FormModal title={`${cell.slot.subject} · ${cell.period} · ${fdate(date)}`} size="wide" onClose={onClose} onSubmit={async () => { await api.put('/lessons', { ...f, class_id: classId, plan_date: date, period_id: cell.period_id }); onSaved('Lesson plan saved'); }}>
        <p className="muted small" style={{ margin: 0 }}>Taught by {cell.slot.teacher_name || 'unassigned'} · {cell.start_time}-{cell.end_time}</p>
        <Input label="Topic *" value={f.topic} onChange={set('topic')} required maxLength={200} autoFocus />
        <div className="form-grid">
          <Textarea label="Learning objectives" value={f.objectives} onChange={set('objectives')} maxLength={600} /><Textarea label="Activities / method" value={f.activities} onChange={set('activities')} maxLength={600} />
          <Input label="Resources" value={f.resources} onChange={set('resources')} maxLength={300} /><Input label="Assessment" value={f.assessment} onChange={set('assessment')} maxLength={300} />
          <Input label="Homework" value={f.homework} onChange={set('homework')} maxLength={300} /><Select label="Status" value={f.status} onChange={set('status')} options={STATUS} />
          <Textarea full label="Remarks after the class" value={f.remarks} onChange={set('remarks')} maxLength={300} />
        </div>
        {p.id && <div><Button type="button" variant="danger" icon={Trash2} onClick={remove}>Remove plan</Button></div>}
      </FormModal>{node}
    </>
  );
}

/** Read-only view: you may read a colleague's plan (admin / class teacher / other subject teacher of the class) but not change it. */
function PlanView({ cell, date, onClose }) {
  const p = cell.plan; const row = (label, v) => v ? <div><div className="muted small">{label}</div><div>{v}</div></div> : null;
  return (
    <Modal title={`${cell.slot.subject} · ${cell.period} · ${fdate(date)}`} size="wide" onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
      <div className="stack">
        <div className="row"><Badge tone={TONE[p.status]}>{cap(p.status)}</Badge><span className="muted small">Taught by {cell.slot.teacher_name || 'unassigned'}. Only that teacher, the class teacher or the administrator can change this plan.</span></div>
        <h4 style={{ margin: 0 }}>{p.topic}</h4>
        {row('Learning objectives', p.objectives)}{row('Activities / method', p.activities)}{row('Resources', p.resources)}{row('Assessment', p.assessment)}{row('Homework', p.homework)}{row('Remarks after the class', p.remarks)}
      </div>
    </Modal>
  );
}

function Planner({ classes }) {
  const toast = useToast(); const [ask, askNode] = useConfirm(); const [cid, setCid] = useLocalState('erp_lesson_class', '');
  // The week starts empty: the server answers with the current week in the SCHOOL's time zone (a browser in another zone must not pick the wrong Monday).
  const [week, setWeek] = useState(''); const [edit, setEdit] = useState(null); const [view, setView] = useState(null); const [print, setPrint] = useState(null);
  const list = classes.data?.rows || [];
  useEffect(() => { if (list.length && !list.some((c) => String(c.id) === String(cid))) setCid(String(list[0].id)); }, [list, cid, setCid]);
  const { data, loading, error, reload } = useFetch(cid ? `/lessons/week?class_id=${cid}${week ? `&date=${week}` : ''}` : null);
  const start = week || data?.week_start || '';
  const go = (n) => setWeek(addDays(start || mondayOf(new Date().toISOString().slice(0, 10)), n));
  const copy = async () => { try { const r = await api.post('/lessons/copy-week', { class_id: Number(cid), from_date: start, to_date: addDays(start, 7) }); toast(r.copied ? `${r.copied} plans copied to next week` : 'Nothing to copy: next week already has plans for those periods', r.copied ? 'ok' : 'bad'); setWeek(addDays(start, 7)); } catch (e) { toast(e.message, 'bad'); } };
  const openPrint = async () => { try { setPrint(await api.get(`/lessons/print?class_id=${cid}&from=${start}&to=${addDays(start, 5)}`)); } catch (e) { toast(e.message, 'bad'); } };
  const setStatus = async (plan, status) => { try { await api.post(`/lessons/${plan.id}/status`, { status }); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const dropOrphan = async (l) => { if (!(await ask({ title: 'Remove this plan?', message: `${l.subject}, ${l.period} on ${fdate(l.plan_date)}: it no longer matches the timetable.`, confirm: 'Remove', danger: true }))) return; try { await api.del(`/lessons/${l.id}`); reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <div className="row" style={{ margin: '0 0 14px', flexWrap: 'wrap' }}>
        <Select value={cid} onChange={(v) => { setCid(v); }} options={list.map((c) => ({ value: c.id, label: c.label }))} aria-label="Class" />
        <Button icon={ChevronLeft} onClick={() => go(-7)} aria-label="Previous week" disabled={!start} />
        <b>{start ? `${fdate(start)} to ${fdate(addDays(start, 5))}` : '...'}</b>
        <Button icon={ChevronRight} onClick={() => go(7)} aria-label="Next week" disabled={!start} />
        <Button size="sm" variant="ghost" onClick={() => setWeek('')}>This week</Button>
        <span className="grow" />
        <Button icon={Printer} onClick={openPrint} disabled={!cid || !start}>Print week</Button><Button icon={Copy} onClick={copy} disabled={!cid || !start}>Copy to next week</Button>
      </div>
      <ErrorBox error={error} retry={reload} />
      {!cid && !classes.loading && <Empty title="No class assigned to you">Ask the administrator to add you as a subject teacher or class teacher.</Empty>}
      {loading && !data && <Loading />}
      {data && !data.periods.length && <Alert tone="warn">No periods are set up yet. Add periods and the timetable first.</Alert>}
      {data?.orphans?.length > 0 && <Alert tone="warn"><b>{data.orphans.length} plan{data.orphans.length > 1 ? 's' : ''} no longer match the timetable.</b> The period was moved or removed after the plan was written.
        <div className="stack" style={{ marginTop: 6 }}>{data.orphans.map((l) => <div key={l.id} className="row small"><span>{fdate(l.plan_date)} · {l.period} · {l.subject}: {l.topic}</span><Button size="sm" variant="danger" icon={Trash2} onClick={() => dropOrphan(l)}>Remove</Button></div>)}</div></Alert>}
      {data && data.periods.length > 0 && <Card pad={false}><div className="table-wrap"><table className="table lesson-grid">
        <thead><tr><th>Period</th>{data.days.map((d) => <th key={d.date} className={d.date === data.today ? 'lesson-today' : ''}>{DAY[d.day]} <span className="muted">{fdate(d.date).slice(0, 6)}</span></th>)}</tr></thead>
        <tbody>{data.periods.map((p, pi) => <tr key={p.id}>
          <td><b>{p.name}</b><div className="muted small">{p.start_time}-{p.end_time}</div></td>
          {data.days.map((d) => { const c = d.cells[pi]; return <td key={d.date} className={d.date === data.today ? 'lesson-today' : ''}>
            {!c.slot ? <span className="muted small">no lesson</span> : <div className="lesson-cell">
              <div className="small bold">{c.slot.subject}</div><div className="muted small">{c.slot.teacher_name}</div>
              {c.plan ? <button type="button" className="lesson-plan" onClick={() => (c.can_edit ? setEdit({ cell: c, date: d.date }) : setView({ cell: c, date: d.date }))} title={c.can_edit ? 'Edit this plan' : 'View this plan'}>
                <span>{c.plan.topic}</span><span className="row" style={{ gap: 6 }}><Badge tone={TONE[c.plan.status]}>{cap(c.plan.status)}</Badge>{!c.can_edit && <Eye size={13} aria-label="View only" />}</span></button>
                : c.can_edit ? <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEdit({ cell: c, date: d.date })}><Plus size={14} /> Plan</button> : <span className="muted small">not planned</span>}
              {c.plan && c.can_edit && c.plan.status !== 'completed' && <button type="button" className="link-btn small" onClick={() => setStatus(c.plan, 'completed')}>Mark done</button>}
            </div>}</td>; })}
        </tr>)}</tbody></table></div></Card>}
      {edit && <PlanForm cell={edit.cell} date={edit.date} classId={Number(cid)} onClose={() => setEdit(null)} onSaved={(m) => { setEdit(null); toast(m); reload(); }} />}
      {view && <PlanView cell={view.cell} date={view.date} onClose={() => setView(null)} />}
      {askNode}
      {print && <PrintModal title="Lesson plans" onClose={() => setPrint(null)}>
        <BrandHead brand={print.brand} title="LESSON PLAN" sub={`Class ${print.class} · ${fdate(print.from)} to ${fdate(print.to)}`} />
        {print.rows.length === 0 ? <p className="muted">No lesson plans for this week.</p> : <table className="table print-table"><thead><tr><th>Date</th><th>Period</th><th>Subject / teacher</th><th>Topic</th><th>Objectives & activities</th><th>Homework</th><th>Status</th></tr></thead>
          <tbody>{print.rows.map((l) => <tr key={l.id}><td>{fdate(l.plan_date)}</td><td>{l.period}</td><td><b>{l.subject}</b><div className="small">{l.teacher_name}</div></td><td>{l.topic}</td><td className="small">{[l.objectives, l.activities].filter(Boolean).join(' / ')}</td><td className="small">{l.homework}</td><td>{cap(l.status)}</td></tr>)}</tbody></table>}
        <div className="sign-row"><span>Class teacher</span><span>Principal</span></div>
      </PrintModal>}
    </>
  );
}

/** Who has planned their periods, and who is behind. The administrator sees every teacher; a teacher sees their own line. */
function Coverage() {
  const { user } = useAuth(); const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const q = `/lessons/overview${from && to ? `?from=${from}&to=${to}` : ''}`;
  const { data, loading, error, reload } = useFetch(q);
  useEffect(() => { if (data && !from) { setFrom(data.from); setTo(data.to); } }, [data, from]);
  const t = data?.totals || {};
  const thisWeek = () => { setFrom(''); setTo(''); };
  return (
    <>
      <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <div style={{ width: 160 }}><Input label="From" type="date" value={from} onChange={setFrom} /></div><div style={{ width: 160 }}><Input label="To" type="date" value={to} onChange={setTo} /></div>
        <Button size="sm" variant="ghost" onClick={thisWeek}>This week</Button><Button size="sm" variant="ghost" onClick={() => { const m = new Date().toISOString().slice(0, 7); setFrom(`${m}-01`); setTo(addDays(`${m}-01`, 30)); }}>This month</Button>
      </div>
      <ErrorBox error={error} retry={reload} />
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <Stat label="Periods in range" value={t.periods ?? '-'} /><Stat label="Planned" value={t.planned ?? '-'} sub={t.coverage != null ? `${t.coverage}% coverage` : ''} tone="ok" />
        <Stat label="Completed" value={t.completed ?? '-'} tone="ok" /><Stat label="Past periods with no plan" value={t.overdue_unplanned ?? '-'} tone={t.overdue_unplanned ? 'bad' : 'ok'} />
      </div>
      <Card pad={false}>
        <Table loading={loading && !data} rows={data?.rows || []} rowKey="teacher_id" empty="No timetable periods in this range" columns={[
          { title: user.role === 'admin' ? 'Teacher' : 'You', render: (r) => <b>{r.teacher}</b> },
          { title: 'Periods', key: 'periods', align: 'right' }, { title: 'Planned', key: 'planned', align: 'right' }, { title: 'Done', key: 'completed', align: 'right' }, { title: 'Skipped', key: 'skipped', align: 'right' },
          { title: 'Coverage', render: (r) => r.coverage == null ? '-' : <div style={{ minWidth: 120 }}><Progress value={r.coverage} /><span className="small muted">{r.coverage}%</span></div> },
          { title: 'Past, not planned', align: 'right', render: (r) => (r.overdue_unplanned ? <span style={{ color: 'var(--bad)' }}><b>{r.overdue_unplanned}</b></span> : <span className="muted">0</span>) },
        ]} />
      </Card>
    </>
  );
}

export default function Lessons() {
  const { user } = useAuth(); const classes = useFetch('/classes?mine=1'); const [tab, setTab] = usePageTab('lessons', 'planner');
  return (
    <>
      <PageHead title="Lesson plans" sub={user.role === 'admin' ? 'Plan every period of the week from the class timetable, and see which teachers are behind.' : 'Plan every period of the week from the class timetable.'} />
      <div style={{ marginBottom: 16 }}><Tabs value={tab} onChange={setTab} tabs={[{ id: 'planner', label: 'Weekly planner' }, { id: 'coverage', label: user.role === 'admin' ? 'Coverage by teacher' : 'My coverage' }]} /></div>
      {tab === 'coverage' ? <Coverage /> : <Planner classes={classes} />}
    </>
  );
}
