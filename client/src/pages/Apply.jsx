import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Copy, FileUp, Search, Send, Trash2, Home } from 'lucide-react';
import { api, setSchool } from '../lib/api.js';
import { Logo } from '../components/Logo.jsx';
import { Alert, Badge, Button, Input, Select, Textarea } from '../components/ui.jsx';
import { fdate } from '../lib/format.js';

const KINDS = [['birth_certificate', 'Birth certificate'], ['photo', 'Child photo'], ['marksheet', 'Last report card'], ['transfer_certificate', 'Transfer certificate'], ['address_proof', 'Address proof'], ['other', 'Other']];
const STEPS = ['School & class', 'Child', 'Parent', 'Documents'];
const blank = { session_id: '', applying_class: '', branch_id: '', applicant_name: '', dob: '', gender: '', blood_group: '', previous_school: '', previous_class: '', guardian_name: '', relation: 'Father', mobile: '', alt_mobile: '', email: '', address: '', message: '', website: '' };

/** Shared by the form and the tracker: which school are we talking to. */
function useSchoolChoice() {
  const [qs] = useSearchParams();
  const [schools, setSchools] = useState(null); const [code, setCode] = useState((qs.get('school') || '').toLowerCase());
  useEffect(() => { api.get('/public/schools').then((r) => { const rows = r.rows || []; setSchools(rows); if (rows.length === 1) setCode(rows[0].code); }).catch(() => setSchools([])); }, []);
  useEffect(() => { setSchool(code || ''); }, [code]);
  return { schools, code, setCode };
}

function Shell({ brand, children }) {
  return (
    <div className="pub">
      <header className="pub-head"><Link to="/" aria-label="Home"><Logo height={46} /></Link><div className="grow" />{brand?.logo_url && <img src={brand.logo_url} alt="" style={{ height: 36 }} />}{brand?.name && <b>{brand.name}</b>}<Link className="btn btn-sm" to="/"><Home size={14} /> Home</Link><Link className="btn btn-sm" to="/login">Sign in</Link></header>
      <main className="pub-main">{children}</main>
    </div>
  );
}

function SchoolPicker({ schools, code, setCode }) {
  if (!schools || schools.length <= 1) return null;
  return <Select label="School *" value={code} onChange={setCode} placeholder="Choose the school" options={schools.map((s) => ({ value: s.code, label: s.name }))} required />;
}

export default function Apply() {
  const { schools, code, setCode } = useSchoolChoice();
  const [opt, setOpt] = useState(null); const [err, setErr] = useState('');
  const [step, setStep] = useState(0); const [f, setF] = useState(blank); const [files, setFiles] = useState([]); const [busy, setBusy] = useState(false); const [done, setDone] = useState(null); const [copied, setCopied] = useState(false);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const needsPick = schools && schools.length > 1 && !code;
  useEffect(() => {
    if (!schools || needsPick) { setOpt(null); return; }
    setErr(''); api.get('/public/admissions/options').then((o) => { setOpt(o); setF((x) => ({ ...x, session_id: o.sessions.length === 1 ? String(o.sessions[0].id) : '' })); }).catch((e) => setErr(e.message));
  }, [schools, code, needsPick]);
  const session = opt?.sessions.find((s) => String(s.id) === String(f.session_id));
  const classOptions = useMemo(() => (session?.class_name ? [session.class_name] : opt?.class_names || []), [session, opt]);
  useEffect(() => { if (session?.class_name) setF((x) => ({ ...x, applying_class: session.class_name })); }, [session]);

  const problem = (s) => {
    if (s === 0) { if (!f.session_id && opt?.sessions.length) return 'Choose the admission session'; if (!f.applying_class) return 'Choose the class you are applying for'; }
    if (s === 1) { if (!f.applicant_name.trim()) return "Enter the child's name"; if (!f.dob) return "Enter the child's date of birth"; if (!f.gender) return 'Choose the gender'; }
    if (s === 2) { if (!f.guardian_name.trim()) return "Enter the parent or guardian's name"; if (!/^\+?\d[\d\s-]{8,13}$/.test(f.mobile.trim())) return 'Enter a valid mobile number'; if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) return 'The e-mail address is not valid'; }
    return '';
  };
  const next = () => { const p = problem(step); if (p) { setErr(p); return; } setErr(''); setStep(step + 1); window.scrollTo({ top: 0 }); };
  const addFiles = (e) => { const list = [...e.target.files]; e.target.value = ''; setFiles((cur) => [...cur, ...list.map((file) => ({ file, kind: file.type.startsWith('image/') ? 'photo' : 'other' }))].slice(0, 4)); };
  const submit = async () => {
    for (let s = 0; s < 3; s++) { const p = problem(s); if (p) { setStep(s); setErr(p); return; } }
    setBusy(true); setErr('');
    try {
      const fd = new FormData(); Object.entries(f).forEach(([k, v]) => { if (v !== '' && v != null) fd.append(k, v); });
      files.forEach((x) => { fd.append('docs', x.file); fd.append('doc_kinds', x.kind); });
      setDone(await api.upload('/public/admissions/apply', fd));
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  if (done) return (
    <Shell brand={opt?.school}><div className="card" style={{ textAlign: 'center', padding: 36 }}>
      <CheckCircle2 size={56} color="var(--ok)" /><h2 style={{ margin: '12px 0 6px' }}>Application received</h2>
      <p className="muted">Keep this reference number. You need it with your mobile number to see how the application is going.</p>
      <div className="ref-box">{done.ref_no}</div>
      <div className="row" style={{ justifyContent: 'center', marginTop: 18 }}>
        <Button icon={Copy} onClick={() => { navigator.clipboard?.writeText(done.ref_no); setCopied(true); }}>{copied ? 'Copied' : 'Copy reference'}</Button>
        <Link className="btn btn-primary" to={`/apply/track?ref=${encodeURIComponent(done.ref_no)}${code ? `&school=${encodeURIComponent(code)}` : ''}`}><Search size={16} /> Track application</Link>
      </div>
      <p className="small muted" style={{ marginTop: 18 }}>The school will contact you on {f.mobile}{f.email ? ` and ${f.email}` : ''}.</p>
    </div></Shell>
  );

  return (
    <Shell brand={opt?.school}>
      <h1 style={{ fontSize: 28, fontWeight: 800 }}>Apply for admission</h1>
      <p className="muted" style={{ margin: '4px 0 0' }}>It takes about five minutes. Fields marked * are required. <Link to="/apply/track">Already applied? Track your application</Link></p>
      {schools && schools.length > 1 && <div className="card" style={{ marginTop: 16 }}><SchoolPicker schools={schools} code={code} setCode={setCode} /></div>}
      {needsPick ? <Alert>Choose a school to continue.</Alert> : !opt ? (err ? <Alert tone="bad">{err}</Alert> : <div className="skeleton" style={{ height: 180, marginTop: 16 }} />) : !opt.accepting ? (
        <div className="card" style={{ marginTop: 16 }}><Alert tone="warn">{opt.online_open ? 'No admission session is open right now.' : 'This school is not taking online applications at the moment.'} Please contact the school office.</Alert>
          {opt.upcoming.length > 0 && <p>Coming up: {opt.upcoming.map((u) => `${u.name} (opens ${fdate(u.starts_on)})`).join(', ')}.</p>}</div>
      ) : <>
        {opt.instructions && <Alert tone="info">{opt.instructions}</Alert>}
        <div className="wizard-steps" aria-label="Progress">{STEPS.map((s, i) => <div key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>{i + 1}. {s}</div>)}</div>
        {err && <Alert tone="bad">{err}</Alert>}
        <div className="card stack" style={{ gap: 16 }}>
          <div className="hp" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => set('website')(e.target.value)} /></label></div>
          {step === 0 && <div className="form-grid">
            {opt.sessions.length > 0 && <Select full label="Admission session *" value={f.session_id} onChange={set('session_id')} placeholder="Choose" options={opt.sessions.map((s) => ({ value: String(s.id), label: `${s.name}${s.class_name ? ` · class ${s.class_name}` : ''}${s.seats_left != null ? ` · ${s.seats_left} seats left` : ''}` }))} />}
            <Select label="Class applying for *" value={f.applying_class} onChange={set('applying_class')} placeholder="Choose" options={classOptions} disabled={!!session?.class_name} />
            {opt.branches.length > 1 && <Select label="Branch" value={f.branch_id} onChange={set('branch_id')} placeholder="Any" options={opt.branches.map((b) => ({ value: String(b.id), label: b.name }))} />}
            {opt.fee_note && <div className="full small muted">{opt.fee_note}</div>}
          </div>}
          {step === 1 && <div className="form-grid">
            <Input full label="Child's full name *" value={f.applicant_name} onChange={set('applicant_name')} autoComplete="off" />
            <Input label="Date of birth *" type="date" value={f.dob} onChange={set('dob')} max={new Date().toISOString().slice(0, 10)} />
            <Select label="Gender *" value={f.gender} onChange={set('gender')} placeholder="Choose" options={[{ value: 'male', label: 'Boy' }, { value: 'female', label: 'Girl' }, { value: 'other', label: 'Other' }]} />
            <Select label="Blood group" value={f.blood_group} onChange={set('blood_group')} placeholder="Not known" options={['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']} />
            <Input label="Previous school" value={f.previous_school} onChange={set('previous_school')} /><Input label="Previous class" value={f.previous_class} onChange={set('previous_class')} />
          </div>}
          {step === 2 && <div className="form-grid">
            <Input label="Parent / guardian name *" value={f.guardian_name} onChange={set('guardian_name')} />
            <Select label="Relation" value={f.relation} onChange={set('relation')} options={['Father', 'Mother', 'Guardian']} />
            <Input label="Mobile *" inputMode="tel" value={f.mobile} onChange={set('mobile')} hint="Updates are sent here. You need it to track the application." />
            <Input label="Alternate mobile" inputMode="tel" value={f.alt_mobile} onChange={set('alt_mobile')} />
            <Input full label="E-mail" type="email" value={f.email} onChange={set('email')} />
            <Textarea full label="Address" rows={2} value={f.address} onChange={set('address')} />
            <Textarea full label="Anything the school should know" rows={2} value={f.message} onChange={set('message')} />
          </div>}
          {step === 3 && <div className="stack">
            <div className="drop"><FileUp /><div><b>Attach documents</b> (optional, up to 4 files)</div><div className="small muted">PDF, JPEG, PNG or WEBP, 2 MB each. You can also bring originals to the school.</div>
              <label className="btn" style={{ marginTop: 10 }}>Choose files<input type="file" hidden multiple accept="application/pdf,image/jpeg,image/png,image/webp" onChange={addFiles} disabled={files.length >= 4} /></label></div>
            {files.map((x, i) => <div className="row" key={i}><span className="grow">{x.file.name} <span className="muted small">{Math.max(1, Math.round(x.file.size / 1024))} KB</span></span>
              <Select value={x.kind} onChange={(v) => setFiles((fs) => fs.map((y, j) => (j === i ? { ...y, kind: v } : y)))} options={KINDS.map(([v, l]) => ({ value: v, label: l }))} aria-label="Document type" />
              <button className="btn btn-icon btn-sm" aria-label="Remove" onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}><Trash2 size={15} /></button></div>)}
            <div className="card" style={{ background: 'var(--surface-2)' }}><b>Please check</b>
              <div className="small" style={{ marginTop: 6, lineHeight: 1.7 }}>Child: <b>{f.applicant_name}</b> ({f.gender}), born {fdate(f.dob)}<br />Class: <b>{f.applying_class}</b>{session ? ` · ${session.name}` : ''}<br />Parent: <b>{f.guardian_name}</b>, {f.mobile}</div></div>
          </div>}
          <div className="row between">
            <Button icon={ArrowLeft} onClick={() => { setErr(''); setStep(Math.max(0, step - 1)); }} disabled={step === 0}>Back</Button>
            {step < 3 ? <Button variant="primary" onClick={next}>Next <ArrowRight size={16} /></Button> : <Button variant="primary" icon={Send} loading={busy} onClick={submit}>Submit application</Button>}
          </div>
        </div>
      </>}
    </Shell>
  );
}

export function Track() {
  const { schools, code, setCode } = useSchoolChoice(); const [qs] = useSearchParams();
  const [ref, setRef] = useState(qs.get('ref') || ''); const [mobile, setMobile] = useState(''); const [res, setRes] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (e) => { e.preventDefault(); setBusy(true); setErr(''); setRes(null); try { setRes(await api.post('/public/admissions/track', { ref_no: ref.trim(), mobile: mobile.trim() })); } catch (x) { setErr(x.message); } finally { setBusy(false); } };
  const tone = { admitted: 'ok', offered: 'ok', rejected: 'bad', withdrawn: 'gray', interview: 'warn' }[res?.status] || 'info';
  return (
    <Shell brand={res ? { name: res.school } : null}>
      <h1 style={{ fontSize: 28, fontWeight: 800 }}>Track your application</h1>
      <p className="muted">Enter the reference number you were given and the mobile number on the form. <Link to="/apply">Apply now</Link></p>
      <form className="card stack" onSubmit={go}>
        <SchoolPicker schools={schools} code={code} setCode={setCode} />
        <div className="form-grid"><Input label="Reference number" value={ref} onChange={setRef} placeholder="APP2026-0001" required /><Input label="Mobile number" inputMode="tel" value={mobile} onChange={setMobile} required /></div>
        {err && <Alert tone="bad">{err}</Alert>}
        <div><Button variant="primary" icon={Search} type="submit" loading={busy}>Check status</Button></div>
      </form>
      {res && <div className="card" style={{ marginTop: 16 }}>
        <div className="row between"><div><b style={{ fontSize: 18 }}>{res.applicant_name}</b><div className="muted small">Class {res.applying_class} · {res.ref_no} · applied {fdate(res.submitted_on)}</div></div><Badge tone={tone}>{res.label}</Badge></div>
        {res.interview_at && <Alert tone="warn">Interview on <b>{res.interview_at.replace('T', ' at ')}</b>. Please bring the original documents.</Alert>}
        <div className="tl" style={{ marginTop: 16 }}>{res.timeline.map((t, i) => <div className="tl-i" key={i}><b>{t.label}</b><div className="small muted">{fdate(t.created_at)}</div>{t.note && <div className="small">{t.note}</div>}</div>)}</div>
      </div>}
    </Shell>
  );
}
