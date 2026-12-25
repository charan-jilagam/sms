import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarCheck, Wallet, Bus, Fingerprint, NotebookPen, HeartPulse, Briefcase, FileQuestion, Megaphone, ShieldCheck, Building2, UserPlus, LogIn, Search, MoonStar, Sun } from 'lucide-react';
import { api, setSchool } from '../lib/api.js';
import { useLocalState } from '../lib/hooks.js';
import { Logo } from '../components/Logo.jsx';
import { Badge } from '../components/ui.jsx';

const FEATURES = [
  [UserPlus, 'Online admissions', 'Parents apply from a phone, upload documents and track the result. The office runs a clear pipeline from application to admission.'],
  [CalendarCheck, 'Attendance & results', 'Daily attendance, exams, marks and report cards, with instant alerts to parents.'],
  [Wallet, 'Fees, dues & receipts', 'Monthly or term-wise plans, offline entry, printed receipts and reminders to parents and class teachers.'],
  [Fingerprint, 'Face attendance for staff', 'Teachers mark themselves in with a face scan. Late arrivals pop up for the administrator at once.'],
  [Briefcase, 'HRMS & payroll', 'Payroll tied to attendance, leave and loss of pay, offer and relieving letters.'],
  [NotebookPen, 'Lesson plans & papers', 'Week-wise lesson plans and a question paper builder with an answer key.'],
  [HeartPulse, 'Student care', 'Health and growth records, uniform stock and activity clubs with their fees.'],
  [Bus, 'Transport on OpenStreetMap', 'Routes, stops and live bus tracking for parents.'],
  [Megaphone, 'Notices, posters & community', 'Announcements, event posters and a parent and teacher community.'],
  [Building2, 'Groups of schools & branches', 'One platform, every school and branch with its own private data.'],
  [FileQuestion, 'Question bank', 'Reusable questions by subject, class and difficulty.'],
  [ShieldCheck, 'Safe by design', 'Role-based access, an append-only audit trail and nightly backups.'],
];

export default function Landing() {
  const nav = useNavigate();
  const [schools, setSchools] = useState([]);
  const [theme, setTheme] = useLocalState('erp_theme', 'light');
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { api.get('/public/schools').then((r) => setSchools(r.rows || [])).catch(() => {}); }, []);
  const apply = (code) => { if (code) setSchool(code); nav(code ? `/apply?school=${encodeURIComponent(code)}` : '/apply'); };
  return (
    <div className="land">
      <header className="land-nav">
        <Logo height={54} />
        <nav className="links" aria-label="Sections"><a href="#features">Features</a><a href="#how">How it works</a><a href="#schools">Schools</a></nav>
        <div className="grow" />
        <button className="btn btn-icon" aria-label="Toggle theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={18} /> : <MoonStar size={18} />}</button>
        <Link className="btn" to="/apply"><UserPlus size={16} /> Apply</Link>
        <Link className="btn btn-grad" to="/login"><LogIn size={16} /> Sign in</Link>
      </header>

      <section className="hero">
        <div className="hero-in">
          <div>
            <Badge tone="info">One Platform. Every Institution.</Badge>
            <h1 style={{ marginTop: 14 }}>The school management system that <span className="grad">runs the whole school.</span></h1>
            <p className="lead">Admissions, attendance, fees, HR, lesson plans and buses in one place, for a single school or a whole group with many branches.</p>
            <div className="cta">
              <Link className="btn btn-grad btn-lg" to="/login"><LogIn size={18} /> Sign in</Link>
              <button className="btn btn-lg" onClick={() => apply(schools.length === 1 ? schools[0].code : '')}><UserPlus size={18} /> Apply for admission</button>
              <Link className="btn btn-lg btn-ghost" to="/apply/track"><Search size={18} /> Track application</Link>
            </div>
            <div className="pillrow"><span>Admin</span><span>Teacher</span><span>Parent</span><span>Student</span><span>Finance</span><span>Driver</span></div>
          </div>
          <div className="mock" aria-hidden="true">
            <div className="mock-top"><i /><i /><i /></div>
            <div className="mock-grid"><div className="mock-stat"><b>230</b><span>Students</span></div><div className="mock-stat"><b>96%</b><span>Present today</span></div><div className="mock-stat"><b>₹4.2L</b><span>Collected</span></div></div>
            <div className="mock-bars">{[40, 62, 55, 78, 70, 92, 84].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div>
            <div className="mock-row"><Fingerprint size={16} /> Anita Rao checked in 8:52 <Badge tone="ok">On time</Badge></div>
            <div className="mock-row"><UserPlus size={16} /> New application APP2026-0042 <Badge tone="info">Received</Badge></div>
            <div className="mock-row"><Wallet size={16} /> Fee receipt #1187 <Badge tone="ok">Paid</Badge></div>
          </div>
        </div>
      </section>

      <section className="sec alt" id="features"><div className="sec-in">
        <h2>Everything a school needs</h2><p className="sub">Switch on exactly the screens each school should have. Nothing you do not use gets in the way.</p>
        <div className="fgrid">{FEATURES.map(([I, t, d]) => <div className="fcard" key={t}><div className="ic"><I size={22} /></div><h3>{t}</h3><p>{d}</p></div>)}</div>
      </div></section>

      <section className="sec" id="how"><div className="sec-in">
        <h2>How admissions work</h2><p className="sub">From the first form to the first day, in four steps.</p>
        <div className="steps">
          <div className="step"><h3>Apply online</h3><p className="muted">Fill in the form and attach documents. You get a reference number straight away.</p></div>
          <div className="step"><h3>School reviews</h3><p className="muted">The school shortlists and may call your child for an interview. You are told by SMS or e-mail.</p></div>
          <div className="step"><h3>Seat offered</h3><p className="muted">Track every step with your reference number and mobile number. No sign-in needed.</p></div>
          <div className="step"><h3>Admitted</h3><p className="muted">The school enrols your child and gives you your parent and student logins.</p></div>
        </div>
        <div className="row" style={{ justifyContent: 'center', marginTop: 28 }}><button className="btn btn-grad btn-lg" onClick={() => apply(schools.length === 1 ? schools[0].code : '')}><UserPlus size={18} /> Start an application</button><Link className="btn btn-lg" to="/apply/track"><Search size={18} /> Track application</Link></div>
      </div></section>

      {schools.length > 0 && <section className="sec alt" id="schools"><div className="sec-in">
        <h2>Our schools</h2><p className="sub">Choose your school to apply or sign in.</p>
        <div className="schools-row">{schools.map((s) => <div className="school-pill" key={s.code}>
          {s.logo_url ? <img src={s.logo_url} alt="" /> : <div className="ph"><Building2 size={20} /></div>}
          <div className="grow"><b>{s.name}</b><div className="small muted">{s.code}</div></div>
          <button className="btn btn-sm btn-primary" onClick={() => apply(s.code)}>Apply</button><Link className="btn btn-sm" to={`/login?school=${encodeURIComponent(s.code)}`}>Sign in</Link>
        </div>)}</div>
      </div></section>}

      <div className="cta-band" style={{ marginTop: 64 }}>
        <div><h2>Ready to sign in?</h2><p>Staff, parents and students use the same sign-in page.</p></div>
        <Link className="btn btn-lg" to="/login" style={{ background: '#fff', color: '#0b2260' }}><LogIn size={18} /> Sign in</Link>
      </div>
      <footer className="land-foot"><Logo height={30} /><span>© {new Date().getFullYear()} VIDYORA. The School Management System.</span></footer>
    </div>
  );
}
