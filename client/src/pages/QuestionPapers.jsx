import { useEffect, useState } from 'react';
import { ArrowLeft, Copy, FileText, Lock, Pencil, Plus, Printer, Sparkles, Trash2, Unlock } from 'lucide-react';
import { api } from '../lib/api.js';
import { useFetch, usePageTab } from '../lib/hooks.js';
import { cap } from '../lib/format.js';
import { Alert, Badge, Button, Card, ErrorBox, FormModal, Input, Loading, PageHead, SearchBox, Select, Table, Tabs, Textarea, useConfirm, useToast } from '../components/ui.jsx';
import { BrandHead, PrintModal } from '../components/brand.jsx';

const KINDS = [{ value: 'mcq', label: 'Multiple choice' }, { value: 'fill', label: 'Fill in the blank' }, { value: 'truefalse', label: 'True or false' }, { value: 'short', label: 'Short answer' }, { value: 'long', label: 'Long answer' }];
const LEVELS = [{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }];
const kindLabel = (k) => KINDS.find((x) => x.value === k)?.label || k;
const optionsOf = (txt) => String(txt || '').split('\n').map((x) => x.trim()).filter(Boolean);

/** Create or edit one question of the bank (or a one-off question inside a paper when `inline` is set). */
function QuestionForm({ q, subjects, classes, defaults = {}, inline, onClose, onSaved }) {
  const [f, setF] = useState({ subject_id: q?.subject_id ?? defaults.subject_id ?? '', class_id: q?.class_id ?? defaults.class_id ?? '', chapter: q?.chapter || '', kind: q?.kind || 'short', marks: q?.marks ?? 1,
    difficulty: q?.difficulty || 'medium', text: q?.text || '', options: (q?.options || []).join('\n'), answer: q?.answer || '', section: defaults.section || 'A' });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const submit = async () => {
    const body = { ...f, subject_id: Number(f.subject_id), class_id: f.class_id === '' ? null : Number(f.class_id), marks: Number(f.marks), options: f.kind === 'mcq' ? optionsOf(f.options) : undefined };
    if (inline) { onSaved({ section: f.section, kind: f.kind, text: f.text, options: f.kind === 'mcq' ? optionsOf(f.options) : null, marks: Number(f.marks) }); return; }
    if (q?.id) await api.put(`/qpapers/questions/${q.id}`, body); else await api.post('/qpapers/questions', body);
    onSaved();
  };
  return (
    <FormModal title={inline ? 'Add your own question' : q ? 'Edit question' : 'New question'} size="wide" onClose={onClose} onSubmit={submit}>
      <div className="form-grid">
        {!inline && <Select label="Subject *" value={f.subject_id} onChange={set('subject_id')} placeholder="Choose" options={subjects.map((s) => ({ value: s.id, label: s.name }))} required />}
        {!inline && <Select label="Class (optional)" value={f.class_id} onChange={set('class_id')} placeholder="Any class" options={classes.map((c) => ({ value: c.id, label: c.label }))} />}
        {!inline && <Input label="Chapter" value={f.chapter} onChange={set('chapter')} />}
        <Select label="Type" value={f.kind} onChange={set('kind')} options={KINDS} /><Input label="Marks" type="number" min="0.5" step="0.5" value={f.marks} onChange={set('marks')} required />
        {!inline && <Select label="Difficulty" value={f.difficulty} onChange={set('difficulty')} options={LEVELS} />}
        {inline && <Input label="Section" value={f.section} onChange={(v) => set('section')(v.toUpperCase().slice(0, 3))} />}
      </div>
      <Textarea label="Question *" value={f.text} onChange={set('text')} required maxLength={1500} />
      {f.kind === 'mcq' && <Textarea label="Options (one per line, 2 to 6)" value={f.options} onChange={set('options')} />}
      {!inline && <Input label="Answer (for the answer key)" value={f.answer} onChange={set('answer')} hint={f.kind === 'truefalse' ? 'True or False' : f.kind === 'mcq' ? 'Copy one of the options exactly' : ''} />}
    </FormModal>
  );
}

function Bank({ subjects, classes }) {
  const toast = useToast(); const [ask, node] = useConfirm(); const [sub, setSub] = useState(''); const [cls, setCls] = useState(''); const [kind, setKind] = useState(''); const [lvl, setLvl] = useState(''); const [q, setQ] = useState(''); const [edit, setEdit] = useState(null);
  const url = `/qpapers/questions?${[sub && `subject_id=${sub}`, cls && `class_id=${cls}`, kind && `kind=${kind}`, lvl && `difficulty=${lvl}`, q && `q=${encodeURIComponent(q)}`].filter(Boolean).join('&')}`;
  const { data, loading, error, reload } = useFetch(url);
  const remove = async (x) => { if (!(await ask({ title: 'Delete this question?', message: 'Papers that already use it keep their own copy.', confirm: 'Delete', danger: true }))) return; try { await api.del(`/qpapers/questions/${x.id}`); reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <SearchBox value={q} onChange={setQ} placeholder="Search questions" />
        <Select value={sub} onChange={setSub} placeholder="All subjects" options={subjects.map((s) => ({ value: s.id, label: s.name }))} /><Select value={cls} onChange={setCls} placeholder="All classes" options={classes.map((c) => ({ value: c.id, label: c.label }))} />
        <Select value={kind} onChange={setKind} placeholder="Any type" options={KINDS} /><Select value={lvl} onChange={setLvl} placeholder="Any level" options={LEVELS} /><span className="grow" />
        <Button variant="primary" icon={Plus} onClick={() => setEdit({})}>New question</Button>
      </div>
      <ErrorBox error={error} retry={reload} />
      <Card pad={false}><Table loading={loading} rows={data?.rows} empty="No questions yet. Add some to build papers from them." columns={[
        { title: 'Question', render: (x) => <div style={{ maxWidth: 520 }}>{x.text}{x.options && <div className="muted small">{x.options.join('  ·  ')}</div>}{x.chapter && <div className="muted small">{x.chapter}</div>}</div> },
        { title: 'Subject', render: (x) => x.subject }, { title: 'Type', render: (x) => kindLabel(x.kind) }, { title: 'Marks', align: 'right', render: (x) => x.marks },
        { title: 'Level', render: (x) => <Badge tone={x.difficulty === 'easy' ? 'ok' : x.difficulty === 'hard' ? 'bad' : 'warn'}>{x.difficulty}</Badge> },
        { title: '', render: (x) => <div className="row end" style={{ flexWrap: 'nowrap' }}><Button size="sm" variant="ghost" icon={Pencil} aria-label="Edit" onClick={() => setEdit(x)} /><Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete" onClick={() => remove(x)} /></div> },
      ]} /></Card>
      {edit && <QuestionForm q={edit.id ? edit : null} subjects={subjects} classes={classes} defaults={{ subject_id: sub, class_id: cls }} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); toast('Question saved'); reload(); }} />}
      {node}
    </>
  );
}

function PaperForm({ paper, subjects, classes, onClose, onSaved }) {
  const [f, setF] = useState({ title: paper?.title || '', exam_name: paper?.exam_name || '', class_id: paper?.class_id || '', subject_id: paper?.subject_id || '', duration_minutes: paper?.duration_minutes || 60, instructions: paper?.instructions || '' });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return (
    <FormModal title={paper ? 'Paper details' : 'New question paper'} onClose={onClose} onSubmit={async () => {
      const body = { ...f, class_id: Number(f.class_id), subject_id: Number(f.subject_id), duration_minutes: Number(f.duration_minutes) };
      if (paper) { await api.put(`/qpapers/${paper.id}`, body); onSaved(paper.id); } else { const r = await api.post('/qpapers', body); onSaved(r.id); }
    }}>
      <Input label="Title *" value={f.title} onChange={set('title')} required placeholder="Unit Test 1 - Mathematics" /><Input label="Exam" value={f.exam_name} onChange={set('exam_name')} placeholder="Term 1" />
      <div className="form-grid"><Select label="Class *" value={f.class_id} onChange={set('class_id')} placeholder="Choose" options={classes.map((c) => ({ value: c.id, label: c.label }))} required /><Select label="Subject *" value={f.subject_id} onChange={set('subject_id')} placeholder="Choose" options={subjects.map((s) => ({ value: s.id, label: s.name }))} required />
        <Input label="Duration (minutes)" type="number" min="5" value={f.duration_minutes} onChange={set('duration_minutes')} /></div>
      <Textarea label="Instructions" value={f.instructions} onChange={set('instructions')} />
    </FormModal>
  );
}

const newRow = () => ({ k: Math.random(), section: 'A', kind: 'mcq', count: 5, marks: 1, difficulty: '' });
function Generate({ onClose, onRun }) {
  const [rows, setRows] = useState([newRow()]); const upd = (k, p) => setRows((r) => r.map((x) => (x.k === k ? { ...x, ...p } : x)));
  return (
    <FormModal title="Build from the question bank" size="wide" submitLabel="Build paper" onClose={onClose} onSubmit={() => onRun(rows.map((r) => ({ section: r.section || 'A', kind: r.kind, count: Number(r.count), marks: r.marks ? Number(r.marks) : undefined, difficulty: r.difficulty || undefined })))}>
      <p className="muted" style={{ margin: 0 }}>Describe each section. Questions are picked at random from the bank for this class and subject. This replaces the questions now in the paper.</p>
      {rows.map((r) => <div key={r.k} className="row" style={{ alignItems: 'flex-end' }}>
        <Input label="Section" value={r.section} onChange={(v) => upd(r.k, { section: v.toUpperCase().slice(0, 3) })} style={{ width: 70 }} /><Select label="Type" value={r.kind} onChange={(v) => upd(r.k, { kind: v })} options={KINDS} />
        <Input label="How many" type="number" min="1" max="100" value={r.count} onChange={(v) => upd(r.k, { count: v })} style={{ width: 90 }} /><Input label="Marks each" type="number" min="0.5" step="0.5" value={r.marks} onChange={(v) => upd(r.k, { marks: v })} style={{ width: 100 }} />
        <Select label="Level" value={r.difficulty} onChange={(v) => upd(r.k, { difficulty: v })} placeholder="Any" options={LEVELS} />
        {rows.length > 1 && <Button type="button" variant="ghost" icon={Trash2} aria-label="Remove section" onClick={() => setRows((x) => x.filter((y) => y.k !== r.k))} />}</div>)}
      <div><Button type="button" icon={Plus} onClick={() => setRows((x) => [...x, { ...newRow(), section: String.fromCharCode(65 + Math.min(x.length, 25)), kind: 'short', count: 3, marks: 2 }])}>Add section</Button></div>
    </FormModal>
  );
}

function Pick({ paper, onClose, onAdd }) {
  const [q, setQ] = useState(''); const [chosen, setChosen] = useState([]); const [section, setSection] = useState('A');
  const { data, loading } = useFetch(`/qpapers/questions?subject_id=${paper.subject_id}&class_id=${paper.class_id}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  const rows = data?.rows || [];
  return (
    <FormModal title="Add questions from the bank" size="wide" submitLabel={`Add ${chosen.length || ''} selected`} onClose={onClose} onSubmit={() => { if (!chosen.length) throw new Error('Tick at least one question'); onAdd(rows.filter((x) => chosen.includes(x.id)).map((x) => ({ section, question_id: x.id, kind: x.kind, text: x.text, options: x.options, marks: x.marks }))); }}>
      <div className="row"><SearchBox value={q} onChange={setQ} /><Input label="Add to section" value={section} onChange={(v) => setSection(v.toUpperCase().slice(0, 3))} style={{ width: 90 }} /></div>
      {loading ? <Loading rows={3} /> : !rows.length ? <p className="muted">No questions in the bank for this class and subject.</p> : <div className="pick-list">{rows.map((x) => <label key={x.id} className="pick-item"><input type="checkbox" checked={chosen.includes(x.id)} onChange={() => setChosen((c) => (c.includes(x.id) ? c.filter((y) => y !== x.id) : [...c, x.id]))} /><div><div>{x.text}</div><div className="muted small">{kindLabel(x.kind)} · {x.marks} marks · {x.difficulty}</div></div></label>)}</div>}
    </FormModal>
  );
}

function PaperSheet({ id, answers, onClose }) {
  const { data, loading } = useFetch(`/qpapers/${id}/print${answers ? '?answers=1' : ''}`);
  return (
    <PrintModal title={answers ? 'Question paper with answers' : 'Question paper'} onClose={onClose}>
      {loading ? <Loading rows={3} /> : data && <>
        <BrandHead brand={data.brand} title={data.paper.exam_name || 'EXAMINATION'} sub={data.with_answers ? 'ANSWER KEY' : undefined} />
        <div className="row between" style={{ margin: '6px 0' }}><div><b>Subject:</b> {data.subject}<br /><b>Class:</b> {data.class_label}</div><div className="right"><b>Time:</b> {data.paper.duration_minutes} minutes<br /><b>Maximum marks:</b> {data.total_marks}</div></div>
        <h3 style={{ textAlign: 'center', margin: '8px 0' }}>{data.paper.title}</h3>
        {data.paper.instructions && <p className="small"><b>Instructions:</b> {data.paper.instructions}</p>}
        <p className="small">Name: ______________________ &nbsp; Roll no.: ________ &nbsp; Date: ____________</p>
        {data.sections.map((s) => <section key={s.section}>
          <div className="row between" style={{ borderTop: '1px solid #999', borderBottom: '1px solid #999', padding: '4px 0', margin: '12px 0 6px' }}><b>Section {s.section}</b><b>[{s.marks} marks]</b></div>
          {s.questions.map((x) => <div key={x.no} className="paper-q"><div className="row between" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}><div>{x.no}. {x.text}</div><b className="nowrap">[{x.marks}]</b></div>
            {x.options && x.options.map((o, i) => <div key={i} className="q-opt">({String.fromCharCode(97 + i)}) {o}</div>)}
            {x.kind === 'long' && !data.with_answers && <div style={{ height: 90 }} />}
            {data.with_answers && x.answer && <div className="small" style={{ color: '#065f46' }}>Answer: {x.answer}</div>}</div>)}
        </section>)}
        <p className="center" style={{ marginTop: 18 }}>*** End of paper ***</p>
      </>}
    </PrintModal>
  );
}

function Builder({ id, subjects, classes, onBack }) {
  const toast = useToast(); const { data, loading, error, reload } = useFetch(`/qpapers/${id}`);
  const [items, setItems] = useState(null); const [dirty, setDirty] = useState(false); const [dlg, setDlg] = useState(null);
  const paper = data?.paper; const locked = paper?.status === 'final';
  useEffect(() => { if (data) { setItems(data.items.map((x) => ({ k: x.id, section: x.section, question_id: x.question_id, kind: x.kind, text: x.text, options: x.options, marks: x.marks }))); setDirty(false); } }, [data]);
  const change = (fn) => { setItems(fn); setDirty(true); };
  const save = async () => { try { const r = await api.put(`/qpapers/${id}/items`, { items: items.map(({ k, ...x }) => x) }); toast(`Saved: ${r.count} questions, ${r.total_marks} marks`); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const act = async (path, msg, method = 'post') => { try { const r = await api[method](`/qpapers/${id}${path}`, {}); if (msg) toast(msg); return r; } catch (e) { toast(e.message, 'bad'); return null; } };
  const total = (items || []).reduce((a, b) => a + Number(b.marks || 0), 0);
  const sections = [...new Set((items || []).map((x) => x.section))].sort();
  if (loading && !data) return <Loading />;
  return (
    <>
      <PageHead title={paper?.title || 'Question paper'} sub={paper ? `${classes.find((c) => c.id === paper.class_id)?.label || ''} · ${subjects.find((x) => x.id === paper.subject_id)?.name || ''} · ${paper.duration_minutes} min` : ''}>
        <Button icon={ArrowLeft} onClick={onBack}>All papers</Button>
        {paper && <Badge tone={locked ? 'ok' : 'gray'}>{locked ? 'Final' : 'Draft'}</Badge>}
      </PageHead>
      <ErrorBox error={error} retry={reload} />
      {dirty && !locked && <Alert tone="warn">You have unsaved changes. <Button size="sm" variant="primary" onClick={save}>Save changes</Button></Alert>}
      <div className="row" style={{ margin: '12px 0' }}>
        {!locked && <><Button icon={Sparkles} onClick={() => setDlg('gen')}>Build from bank</Button><Button icon={Plus} onClick={() => setDlg('pick')}>Pick questions</Button><Button icon={FileText} onClick={() => setDlg('own')}>Add my own question</Button><Button icon={Pencil} onClick={() => setDlg('head')}>Details</Button></>}
        <span className="grow" /><b>{(items || []).length} questions · {total} marks</b>
        {!locked ? <Button icon={Lock} disabled={dirty || !(items || []).length} onClick={async () => { if (await act('/finalize', 'Paper finalised')) reload(); }}>Finalise</Button> : <Button icon={Unlock} onClick={async () => { if (await act('/reopen', 'Paper re-opened')) reload(); }}>Re-open</Button>}
        <Button icon={Printer} disabled={dirty || !(items || []).length} onClick={() => setDlg('print')}>Print</Button><Button disabled={dirty || !(items || []).length} onClick={() => setDlg('key')}>Answer key</Button>
      </div>
      {items && !items.length && <Alert>This paper has no questions yet. Build it from the bank, pick questions, or add your own.</Alert>}
      {sections.map((s) => <Card key={s} title={`Section ${s}`} action={<span className="muted small">{items.filter((x) => x.section === s).reduce((a, b) => a + Number(b.marks), 0)} marks</span>}>
        {items.filter((x) => x.section === s).map((x, i) => <div key={x.k} className="builder-q">
          <div className="grow"><div>{i + 1}. {x.text}</div>{x.options && <div className="muted small">{x.options.map((o, j) => `(${String.fromCharCode(97 + j)}) ${o}`).join('   ')}</div>}<div className="muted small">{kindLabel(x.kind)}{x.question_id ? '' : ' · your own question'}</div></div>
          {!locked && <div className="row" style={{ flexWrap: 'nowrap' }}><Input aria-label="Marks" type="number" min="0.5" step="0.5" style={{ width: 76 }} value={x.marks} onChange={(v) => change((r) => r.map((y) => (y.k === x.k ? { ...y, marks: v } : y)))} />
            <Input aria-label="Section" style={{ width: 56 }} value={x.section} onChange={(v) => change((r) => r.map((y) => (y.k === x.k ? { ...y, section: v.toUpperCase().slice(0, 3) || 'A' } : y)))} />
            <Button size="sm" variant="ghost" icon={Trash2} aria-label="Remove question" onClick={() => change((r) => r.filter((y) => y.k !== x.k))} /></div>}
        </div>)}
      </Card>)}
      {dlg === 'gen' && <Generate onClose={() => setDlg(null)} onRun={async (blueprint) => { const r = await api.post(`/qpapers/${id}/generate`, { blueprint }); toast(`${r.count} questions, ${r.total_marks} marks`); setDlg(null); reload(); }} />}
      {dlg === 'pick' && <Pick paper={paper} onClose={() => setDlg(null)} onAdd={(add) => { change((r) => [...r, ...add.map((x) => ({ ...x, k: Math.random() }))]); setDlg(null); }} />}
      {dlg === 'own' && <QuestionForm inline subjects={subjects} classes={classes} defaults={{ subject_id: paper.subject_id, section: sections[sections.length - 1] || 'A' }} onClose={() => setDlg(null)} onSaved={(x) => { change((r) => [...r, { ...x, k: Math.random(), question_id: null }]); setDlg(null); }} />}
      {dlg === 'head' && <PaperForm paper={paper} subjects={subjects} classes={classes} onClose={() => setDlg(null)} onSaved={() => { setDlg(null); reload(); }} />}
      {dlg === 'print' && <PaperSheet id={id} onClose={() => setDlg(null)} />}{dlg === 'key' && <PaperSheet id={id} answers onClose={() => setDlg(null)} />}
    </>
  );
}

export default function QuestionPapers() {
  const toast = useToast(); const [ask, node] = useConfirm(); const [tab, setTab] = usePageTab('qpapers', 'papers'); const [open, setOpen] = useState(null); const [creating, setCreating] = useState(false);
  const subjects = useFetch('/subjects'); const classes = useFetch('/classes?mine=1'); const papers = useFetch('/qpapers');
  const subs = subjects.data?.rows || []; const cls = classes.data?.rows || [];
  if (open) return <Builder id={open} subjects={subs} classes={cls} onBack={() => { setOpen(null); papers.reload(); }} />;
  const dup = async (p) => { try { const r = await api.post(`/qpapers/${p.id}/duplicate`, {}); toast('Copy created'); setOpen(r.id); } catch (e) { toast(e.message, 'bad'); } };
  const del = async (p) => { if (!(await ask({ title: 'Delete this paper?', message: p.title, confirm: 'Delete', danger: true }))) return; try { await api.del(`/qpapers/${p.id}`); papers.reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <PageHead title="Question bank & papers" sub="Keep questions in a bank, build papers from it or write your own, then print.">{tab === 'papers' && <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New paper</Button>}</PageHead>
      <div style={{ marginBottom: 16 }}><Tabs value={tab} onChange={setTab} tabs={[{ id: 'papers', label: 'Question papers' }, { id: 'bank', label: 'Question bank' }]} /></div>
      {tab === 'bank' ? <Bank subjects={subs} classes={cls} /> : <>
        <ErrorBox error={papers.error} retry={papers.reload} />
        <Card pad={false}><Table loading={papers.loading} rows={papers.data?.rows} empty="No papers yet" onRowClick={(p) => setOpen(p.id)} columns={[
          { title: 'Paper', render: (p) => <div><b>{p.title}</b><div className="muted small">{p.exam_name || ''}</div></div> }, { title: 'Class', render: (p) => p.class_label }, { title: 'Subject', render: (p) => p.subject },
          { title: 'Questions', align: 'right', render: (p) => p.questions }, { title: 'Marks', align: 'right', render: (p) => p.total_marks }, { title: 'Status', render: (p) => <Badge tone={p.status === 'final' ? 'ok' : 'gray'}>{cap(p.status)}</Badge> }, { title: 'Author', render: (p) => p.author },
          { title: '', render: (p) => <div className="row end" style={{ flexWrap: 'nowrap' }} onClick={(e) => e.stopPropagation()}><Button size="sm" variant="ghost" icon={Copy} aria-label="Duplicate" onClick={() => dup(p)} /><Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete" onClick={() => del(p)} /></div> },
        ]} /></Card></>}
      {creating && <PaperForm subjects={subs} classes={cls} onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); setOpen(id); }} />}
      {node}
    </>
  );
}
