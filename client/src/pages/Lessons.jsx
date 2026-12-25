import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Plus, Printer, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useFetch, useLocalState } from '../lib/hooks.js';
import { addDays, cap, fdate, today } from '../lib/format.js';
import { Alert, Badge, Button, Card, Empty, ErrorBox, FormModal, Input, Loading, PageHead, Select, Textarea, useConfirm, useToast } from '../components/ui.jsx';
import { BrandHead, PrintModal } from '../components/brand.jsx';

const STATUS = [{ value: 'planned', label: 'Planned' }, { value: 'in_progress', label: 'In progress' }, { value: 'completed', label: 'Completed' }, { value: 'skipped', label: 'Skipped' }];
const TONE = { planned: 'gray', in_progress: 'warn', completed: 'ok', skipped: 'bad' };
const DAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const mondayOf = (d) => { const x = new Date(`${d}T00:00:00Z`); return addDays(d, -((x.getUTCDay() + 6) % 7)); };

function PlanForm({ cell, date, classId, onClose, onSaved }) {
  const p = cell.plan || {}; const toast = useToast(); const [ask, node] = useConfirm();
  const [f, setF] = useState({ topic: p.topic || '', objectives: p.objectives || '', activities: p.activities || '', resources: p.resources || '', assessment: p.assessment || '', homework: p.homework || '', status: p.status || 'planned', remarks: p.remarks || '' });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const remove = async () => { if (!(await ask({ title: 'Remove this plan?', message: `${cell.slot.subject} on ${fdate(date)}`, confirm: 'Remove', danger: true }))) return; try { await api.del(`/lessons/${p.id}`); onSaved(); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <FormModal title={`${cell.slot.subject} · ${cell.period} · ${fdate(date)}`} size="wide" onClose={onClose} onSubmit={async () => { await api.put('/lessons', { ...f, class_id: classId, plan_date: date, period_id: cell.period_id }); onSaved(); }}>
        <p className="muted small" style={{ margin: 0 }}>Taught by {cell.slot.teacher_name || 'unassigned'} · {cell.start_time}-{cell.end_time}</p>
        <Input label="Topic *" value={f.topic} onChange={set('topic')} required maxLength={200} />
        <div className="form-grid">
          <Textarea label="Learning objectives" value={f.objectives} onChange={set('objectives')} /><Textarea label="Activities / method" value={f.activities} onChange={set('activities')} />
          <Input label="Resources" value={f.resources} onChange={set('resources')} /><Input label="Assessment" value={f.assessment} onChange={set('assessment')} />
          <Input label="Homework" value={f.homework} onChange={set('homework')} /><Select label="Status" value={f.status} onChange={set('status')} options={STATUS} />
          <Textarea full label="Remarks after the class" value={f.remarks} onChange={set('remarks')} />
        </div>
        {p.id && <div><Button type="button" variant="danger" icon={Trash2} onClick={remove}>Remove plan</Button></div>}
      </FormModal>{node}
    </>
  );
}

export default function Lessons() {
  const toast = useToast(); const classes = useFetch('/classes?mine=1'); const [cid, setCid] = useLocalState('erp_lesson_class', '');
  const [week, setWeek] = useState(mondayOf(today())); const [edit, setEdit] = useState(null); const [print, setPrint] = useState(null);
  const list = classes.data?.rows || [];
  useEffect(() => { if (list.length && !list.some((c) => String(c.id) === String(cid))) setCid(String(list[0].id)); }, [list, cid, setCid]);
  const { data, loading, error, reload } = useFetch(cid ? `/lessons/week?class_id=${cid}&date=${week}` : null);
  const copy = async () => { try { const r = await api.post('/lessons/copy-week', { class_id: Number(cid), from_date: week, to_date: addDays(week, 7) }); toast(`${r.copied} plans copied to next week`); setWeek(addDays(week, 7)); } catch (e) { toast(e.message, 'bad'); } };
  const openPrint = async () => { try { setPrint(await api.get(`/lessons/print?class_id=${cid}&from=${week}&to=${addDays(week, 5)}`)); } catch (e) { toast(e.message, 'bad'); } };
  const setStatus = async (plan, status) => { try { await api.post(`/lessons/${plan.id}/status`, { status }); reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <PageHead title="Lesson plans" sub="Plan every period of the week from the class timetable.">
        <Select value={cid} onChange={setCid} options={list.map((c) => ({ value: c.id, label: c.label }))} aria-label="Class" />
        <Button icon={Printer} onClick={openPrint} disabled={!cid}>Print week</Button><Button icon={Copy} onClick={copy} disabled={!cid}>Copy to next week</Button>
      </PageHead>
      <div className="row" style={{ margin: '4px 0 14px' }}>
        <Button icon={ChevronLeft} onClick={() => setWeek(addDays(week, -7))} aria-label="Previous week" /><b>{fdate(week)} to {fdate(addDays(week, 5))}</b><Button icon={ChevronRight} onClick={() => setWeek(addDays(week, 7))} aria-label="Next week" />
        <Button size="sm" variant="ghost" onClick={() => setWeek(mondayOf(today()))}>This week</Button>
      </div>
      <ErrorBox error={error} retry={reload} />
      {!cid && !classes.loading && <Empty title="No class assigned to you" />}
      {loading && !data && <Loading />}
      {data && !data.periods.length && <Alert tone="warn">No periods are set up yet. Add periods and the timetable first.</Alert>}
      {data && data.periods.length > 0 && <Card pad={false}><div className="table-wrap"><table className="table lesson-grid">
        <thead><tr><th>Period</th>{data.days.map((d) => <th key={d.date}>{DAY[d.day]} <span className="muted">{fdate(d.date).slice(0, 6)}</span></th>)}</tr></thead>
        <tbody>{data.periods.map((p, pi) => <tr key={p.id}>
          <td><b>{p.name}</b><div className="muted small">{p.start_time}-{p.end_time}</div></td>
          {data.days.map((d) => { const c = d.cells[pi]; return <td key={d.date}>
            {!c.slot ? <span className="muted small">no lesson</span> : <div className="lesson-cell">
              <div className="small bold">{c.slot.subject}</div><div className="muted small">{c.slot.teacher_name}</div>
              {c.plan ? <button type="button" className="lesson-plan" onClick={() => c.can_edit && setEdit({ cell: c, date: d.date })} disabled={!c.can_edit}><span>{c.plan.topic}</span><Badge tone={TONE[c.plan.status]}>{cap(c.plan.status)}</Badge></button>
                : c.can_edit ? <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEdit({ cell: c, date: d.date })}><Plus size={14} /> Plan</button> : <span className="muted small">not planned</span>}
              {c.plan && c.can_edit && c.plan.status !== 'completed' && <button type="button" className="link-btn small" onClick={() => setStatus(c.plan, 'completed')}>Mark done</button>}
            </div>}</td>; })}
        </tr>)}</tbody></table></div></Card>}
      {edit && <PlanForm cell={edit.cell} date={edit.date} classId={Number(cid)} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); toast('Lesson plan saved'); reload(); }} />}
      {print && <PrintModal title="Lesson plans" onClose={() => setPrint(null)}>
        <BrandHead brand={print.brand} title="LESSON PLAN" sub={`Class ${print.class} · ${fdate(print.from)} to ${fdate(print.to)}`} />
        {print.rows.length === 0 ? <p className="muted">No lesson plans for this week.</p> : <table className="table print-table"><thead><tr><th>Date</th><th>Period</th><th>Subject / teacher</th><th>Topic</th><th>Objectives & activities</th><th>Homework</th><th>Status</th></tr></thead>
          <tbody>{print.rows.map((l) => <tr key={l.id}><td>{fdate(l.plan_date)}</td><td>{l.period}</td><td><b>{l.subject}</b><div className="small">{l.teacher_name}</div></td><td>{l.topic}</td><td className="small">{[l.objectives, l.activities].filter(Boolean).join(' / ')}</td><td className="small">{l.homework}</td><td>{cap(l.status)}</td></tr>)}</tbody></table>}
        <div className="sign-row"><span>Class teacher</span><span>Principal</span></div>
      </PrintModal>}
    </>
  );
}
