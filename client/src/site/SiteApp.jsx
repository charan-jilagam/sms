import { useEffect, useState } from 'react';
import { Link, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowRight, Bus, Building2, CalendarCheck, Check, ClipboardList, Fingerprint, GraduationCap, HeartPulse, LogIn, Megaphone, Menu, MoonStar, NotebookPen, Briefcase, Send, ShieldCheck, Sun, UserPlus, Wallet, X, Search } from 'lucide-react';
import { api, setSchool } from '../lib/api.js';
import { FAQ, FEATURES, PAGES, PRIVACY, PRIVACY_UPDATED, ROLES, SITE, STEPS, pageFor } from './content.js';
import './site.css';

const ICONS = { UserPlus, GraduationCap, CalendarCheck, ClipboardList, NotebookPen, Wallet, Briefcase, Fingerprint, Bus, HeartPulse, Megaphone, Building2 };
const Icon = ({ name, size = 22 }) => { const I = ICONS[name] || ShieldCheck; return <I size={size} aria-hidden="true" />; };

/** Keeps <title>, description and canonical in step with the page when the visitor moves between site pages without a reload. */
function useSeo(page) {
  useEffect(() => {
    document.title = page.title;
    const set = (sel, attr, val) => { const el = document.head.querySelector(sel); if (el) el.setAttribute(attr, val); };
    set('meta[name="description"]', 'content', page.description);
    set('meta[property="og:title"]', 'content', page.title); set('meta[property="og:description"]', 'content', page.description);
    set('meta[name="twitter:title"]', 'content', page.title); set('meta[name="twitter:description"]', 'content', page.description);
    const url = `${window.location.origin}${page.path}`;
    set('link[rel="canonical"]', 'href', url); set('meta[property="og:url"]', 'content', url);
  }, [page]);
}

function ThemeToggle() {
  const [theme, setTheme] = useState(null);                       // unknown until mounted, so the server HTML and the first client render match
  useEffect(() => { setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'); }, []);
  const flip = () => {
    const next = theme === 'dark' ? 'light' : 'dark'; setTheme(next);
    document.documentElement.dataset.theme = next; document.documentElement.style.colorScheme = next;
    try { localStorage.setItem('erp_theme', JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  return <button type="button" className="st-iconbtn" onClick={flip} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>{theme === 'dark' ? <Sun size={18} /> : <MoonStar size={18} />}</button>;
}

function Header() {
  const [open, setOpen] = useState(false); const loc = useLocation();
  useEffect(() => { setOpen(false); }, [loc.pathname, loc.hash]);
  const links = [['/features', 'Features'], ['/#roles', 'For every role'], ['/#faq', 'FAQ'], ['/contact', 'Contact']];
  return (
    <header className="st-header">
      <div className="st-wrap st-header-in">
        <Link to="/" className="st-logo" aria-label="VIDYORA home"><img src="/vidyora-logo.png" alt="VIDYORA" width="150" height="55" /></Link>
        <nav className={`st-nav ${open ? 'open' : ''}`} aria-label="Main">
          {links.map(([to, label]) => (to.startsWith('/#') ? <a key={to} href={to}>{label}</a> : <Link key={to} to={to}>{label}</Link>))}
          <a className="st-nav-signin" href="/login">Sign in</a>
        </nav>
        <div className="st-header-actions">
          <ThemeToggle />
          <a className="st-btn st-btn-ghost st-hide-sm" href="/login"><LogIn size={16} aria-hidden="true" /> Sign in</a>
          <Link className="st-btn st-btn-primary" to="/contact?topic=demo">Book a demo</Link>
          <button type="button" className="st-iconbtn st-menu" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Close menu' : 'Open menu'}>{open ? <X size={20} /> : <Menu size={20} />}</button>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="st-footer">
      <div className="st-wrap st-footer-in">
        <div>
          <img src="/vidyora-logo.png" alt="VIDYORA" width="130" height="48" loading="lazy" />
          <p className="st-muted">The school management system for single schools, branches and school groups.</p>
        </div>
        <nav aria-label="Product"><h2>Product</h2><Link to="/features">Features</Link><a href="/#roles">For every role</a><a href="/#faq">FAQ</a><a href="/apply">Apply for admission</a></nav>
        <nav aria-label="Company"><h2>Company</h2><Link to="/contact">Contact &amp; demo</Link><Link to="/privacy">Privacy policy</Link><a href="/login">Sign in</a></nav>
      </div>
      <div className="st-wrap st-copy">© {new Date().getFullYear()} {SITE.name}. {SITE.tagline}.</div>
    </footer>
  );
}

function Shell({ page, children }) {
  useSeo(page);
  return (
    <>
      <a className="st-skip" href="#main">Skip to content</a>
      <Header />
      <main id="main">{children}</main>
      <Footer />
    </>
  );
}

/* ------------------------------------------------------------------ hero artwork (decorative, built with CSS so it is sharp on every screen and costs no image download) */
function HeroArt() {
  const grid = [['Maths', 'a'], ['Science', 'b'], ['English', 'c'], ['Hindi', 'd'], ['Social', 'a'], ['Computer', 'b'], ['P.E.', 'c'], ['Science', 'b'], ['Maths', 'a'], ['English', 'c'], ['Social', 'a'], ['Hindi', 'd']];
  return (
    <div className="st-art" aria-hidden="true">
      <div className="st-win">
        <div className="st-win-bar"><i /><i /><i /><span>Lesson plans · Class 6-A</span></div>
        <div className="st-win-body">
          <div className="st-tiles"><div><b>230</b><span>Students</span></div><div><b>96%</b><span>Present today</span></div><div><b>42/48</b><span>Periods planned</span></div></div>
          <div className="st-grid">{grid.map(([t, c], i) => <span key={i} className={`st-cell ${c}`}>{t}</span>)}</div>
          <div className="st-bars">{[38, 55, 48, 72, 64, 90, 78, 96].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div>
        </div>
      </div>
      <div className="st-float st-f1"><Fingerprint size={16} /> <div><b>Anita Rao</b><small>Checked in 8:52 · On time</small></div></div>
      <div className="st-float st-f2"><Wallet size={16} /> <div><b>Fee receipt #1187</b><small>Paid · Tuition fee</small></div></div>
      <div className="st-float st-f3"><div className="st-ring"><b>96%</b></div><div><b>Attendance</b><small>Class 6-A today</small></div></div>
    </div>
  );
}

function Hero() {
  return (
    <section className="st-hero">
      <div className="st-wrap st-hero-in">
        <div className="st-hero-copy">
          <p className="st-eyebrow"><span className="st-dot" /> One platform. Every school. Every role.</p>
          <h1>The school management system that <span className="st-grad">runs the whole school.</span></h1>
          <p className="st-lead">VIDYORA brings admissions, attendance, fees, exams, lesson plans, HR and payroll, transport and parent communication into one secure web platform, for a single school or a group with many branches.</p>
          <div className="st-cta">
            <Link className="st-btn st-btn-primary st-btn-lg" to="/contact?topic=demo">Book a free demo <ArrowRight size={18} aria-hidden="true" /></Link>
            <a className="st-btn st-btn-outline st-btn-lg" href="/login"><LogIn size={18} aria-hidden="true" /> Sign in</a>
          </div>
          <ul className="st-checks"><li><Check size={16} aria-hidden="true" /> Nothing to install</li><li><Check size={16} aria-hidden="true" /> Works on phones and computers</li><li><Check size={16} aria-hidden="true" /> Private data for every school</li></ul>
        </div>
        <HeroArt />
      </div>
    </section>
  );
}

function Strip() {
  const items = [['6', 'role-based portals'], ['1 or many', 'schools and branches'], ['Face scan', 'staff attendance'], ['Live', 'school-bus tracking'], ['Full', 'audit trail'], ['Mobile', 'friendly for parents']];
  return <section className="st-strip" aria-label="At a glance"><div className="st-wrap st-strip-in">{items.map(([a, b]) => <div key={b}><b>{a}</b><span>{b}</span></div>)}</div></section>;
}

function Section({ id, eyebrow, title, intro, children, tone }) {
  return (
    <section id={id} className={`st-sec ${tone || ''}`}>
      <div className="st-wrap">
        <div className="st-sec-head">{eyebrow && <p className="st-eyebrow">{eyebrow}</p>}<h2>{title}</h2>{intro && <p className="st-lead">{intro}</p>}</div>
        {children}
      </div>
    </section>
  );
}

const FeatureGrid = ({ items = FEATURES }) => (
  <div className="st-fgrid">{items.map((f) => <article key={f.title} className="st-fcard"><div className="st-ic"><Icon name={f.icon} /></div><h3>{f.title}</h3><p>{f.text}</p></article>)}</div>
);

function Spotlights() {
  const rows = [
    { tag: 'Lesson planning', title: 'Plan every period. See who is behind.', text: 'Teachers get a weekly grid built from the class timetable. Plan the topic, objectives, activities and homework, mark each period done, copy the week forward and print it. Administrators open a coverage report that shows, teacher by teacher, how many periods are planned and how many past periods have no plan.',
      bullets: ['Weekly planner from the real timetable', 'Copy a week forward, print for the principal', 'Coverage report by teacher and date range'], art: 'plan' },
    { tag: 'Fees & accounts', title: 'Fees that collect themselves, almost.', text: 'Define fee heads once, with monthly or term-wise instalments and concessions. Collect at the counter, print numbered receipts and send reminders to parents and class teachers. The cash book, bank deposits, expenses and budgets keep the books honest.',
      bullets: ['Monthly and term-wise plans, concessions, late fees', 'Receipts, dues list and one-tap reminders', 'Cash book, deposits, budgets and reports'], art: 'fees' },
    { tag: 'Admissions to ID card', title: 'From first enquiry to first day.', text: 'Parents apply online and get a reference number to track their application. The office moves each application through review, interview, seat offered and admitted, and the student, parent logins and ID card are ready.',
      bullets: ['Public application form per school', 'Interview scheduling and status updates by SMS or e-mail', 'Parent and student logins created on admission'], art: 'adm' },
  ];
  return (
    <section className="st-sec st-alt" aria-label="Product highlights">
      <div className="st-wrap st-spots">
        <p className="st-muted st-small st-center" style={{ margin: 0 }}>Illustrations on this page use sample data.</p>
        {rows.map((r, i) => (
          <div key={r.tag} className={`st-spot ${i % 2 ? 'rev' : ''}`}>
            <div><p className="st-eyebrow">{r.tag}</p><h2>{r.title}</h2><p className="st-lead">{r.text}</p><ul className="st-list">{r.bullets.map((b) => <li key={b}><Check size={16} aria-hidden="true" /> {b}</li>)}</ul></div>
            <div className={`st-spot-art ${r.art}`} aria-hidden="true">
              {r.art === 'plan' && <><div className="row h"><b>Coverage by teacher</b><span>This week</span></div>{[['Anita Sharma', 92], ['Meera Nair', 78], ['Suresh Rao', 61], ['Priya Das', 45]].map(([n, v]) => <div className="row" key={n}><span>{n}</span><div className="bar"><i style={{ width: `${v}%` }} /></div><em>{v}%</em></div>)}</>}
              {r.art === 'fees' && <><div className="row h"><b>Dues and collection</b><span>Term 1</span></div><div className="kpis"><div><small>Billed</small><b>₹12.4L</b></div><div><small>Collected</small><b>₹9.8L</b></div><div><small>Overdue</small><b className="bad">₹1.1L</b></div></div><div className="row"><span>Receipt #1187</span><em className="ok">Paid</em></div><div className="row"><span>Receipt #1188</span><em className="ok">Paid</em></div><div className="row"><span>Reminder sent to 42 families</span><em>Today</em></div></>}
              {r.art === 'adm' && <><div className="row h"><b>Admission pipeline</b><span>2027-28</span></div><div className="pipe"><span>Received<b>38</b></span><span>Interview<b>14</b></span><span>Offered<b>9</b></span><span>Admitted<b>6</b></span></div><div className="row"><span>Application APP-0042</span><em>Interview</em></div><div className="row"><span>Application APP-0043</span><em className="ok">Offered</em></div></>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Roles() {
  return (
    <Section id="roles" eyebrow="Built for everyone in the school" title="One system, six role-based portals" intro="Every person signs in and sees only the screens that belong to their job. Nothing they should not touch, nothing they do not need.">
      <div className="st-roles">{ROLES.map((r) => <article key={r.key} className="st-role"><h3>{r.title}</h3><p className="st-muted">{r.blurb}</p><ul>{r.points.map((p) => <li key={p}><Check size={15} aria-hidden="true" /> {p}</li>)}</ul></article>)}</div>
    </Section>
  );
}

function HowItWorks() {
  return (
    <Section id="how" eyebrow="Getting started" title="Up and running in four steps" tone="st-alt">
      <ol className="st-steps">{STEPS.map((s, i) => <li key={s.title}><span className="st-num">{i + 1}</span><h3>{s.title}</h3><p>{s.text}</p></li>)}</ol>
    </Section>
  );
}

function Trust() {
  const items = [['Private by design', 'Every school has its own database, logo and users. One school can never see another.'], ['Role-based access', 'Administrators, teachers, accounts staff, parents, students and drivers each get exactly the screens they need.'], ['Audit trail', 'Important actions are written to a log that cannot be edited, so you always know who did what.'], ['Backups and control', 'Nightly backups, scheduled jobs and per-school switches for the screens each school should see.']];
  return (
    <Section eyebrow="Built to be trusted" title="Secure, accountable and ready to grow" intro="From one classroom to many campuses, VIDYORA keeps the data safe and the people accountable.">
      <div className="st-trust">{items.map(([t, d]) => <div key={t}><ShieldCheck size={22} aria-hidden="true" /><h3>{t}</h3><p>{d}</p></div>)}</div>
    </Section>
  );
}

function Faq() {
  return (
    <Section id="faq" eyebrow="Questions" title="Frequently asked questions" tone="st-alt">
      <div className="st-faq">{FAQ.map((f) => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
    </Section>
  );
}

function Schools() {
  const [schools, setSchools] = useState([]);
  useEffect(() => { api.get('/public/schools').then((r) => setSchools(r.rows || [])).catch(() => {}); }, []);
  if (!schools.length) return null;
  const open = (code, to) => { setSchool(code); window.location.href = `${to}?school=${encodeURIComponent(code)}`; };
  return (
    <Section id="schools" eyebrow="Schools on VIDYORA" title="Find your school" intro="Choose your school to sign in, or to apply for admission.">
      <div className="st-schools">{schools.map((s) => <div className="st-school" key={s.code}>
        {s.logo_url ? <img src={s.logo_url} alt="" width="44" height="44" loading="lazy" /> : <span className="st-school-ph"><Building2 size={20} aria-hidden="true" /></span>}
        <div><b>{s.name}</b><small>{s.code}</small></div>
        <button type="button" className="st-btn st-btn-sm" onClick={() => open(s.code, '/apply')}><UserPlus size={14} aria-hidden="true" /> Apply</button>
        <button type="button" className="st-btn st-btn-sm st-btn-primary" onClick={() => open(s.code, '/login')}>Sign in</button>
      </div>)}</div>
    </Section>
  );
}

function CtaBand() {
  return (
    <section className="st-band"><div className="st-wrap st-band-in">
      <div><h2>See VIDYORA with your own classes and fees.</h2><p>Book a short demo. We will walk through the screens your school will use every day.</p></div>
      <div className="st-cta"><Link className="st-btn st-btn-white st-btn-lg" to="/contact?topic=demo">Book a free demo <ArrowRight size={18} aria-hidden="true" /></Link><a className="st-btn st-btn-line st-btn-lg" href="/apply/track"><Search size={18} aria-hidden="true" /> Track an application</a></div>
    </div></section>
  );
}

function Home({ page }) {
  return (
    <Shell page={page}>
      <Hero />
      <Strip />
      <Section id="features" eyebrow="Everything in one place" title="Everything a school needs to run smoothly" intro="Twelve connected modules share one set of students, staff and classes, so nobody types the same thing twice."><FeatureGrid /><p className="st-center"><Link className="st-btn st-btn-outline" to="/features">See all features <ArrowRight size={16} aria-hidden="true" /></Link></p></Section>
      <Spotlights />
      <Roles />
      <HowItWorks />
      <Trust />
      <Schools />
      <Faq />
      <CtaBand />
    </Shell>
  );
}

function Features({ page }) {
  const groups = [
    ['Admissions & students', ['UserPlus', 'GraduationCap']], ['Academics', ['CalendarCheck', 'ClipboardList', 'NotebookPen']], ['Money & people', ['Wallet', 'Briefcase', 'Fingerprint']], ['Campus life', ['Bus', 'HeartPulse', 'Megaphone', 'Building2']],
  ];
  return (
    <Shell page={page}>
      <section className="st-pagehead"><div className="st-wrap"><nav className="st-crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link> / <span>Features</span></nav>
        <h1>School ERP features that cover the whole school</h1><p className="st-lead">Every VIDYORA module shares the same students, staff and classes. Switch on exactly the screens each school needs.</p></div></section>
      {groups.map(([g, icons]) => (
        <Section key={g} title={g} tone={groups.findIndex((x) => x[0] === g) % 2 ? 'st-alt' : ''}><FeatureGrid items={FEATURES.filter((f) => icons.includes(f.icon))} /></Section>
      ))}
      <Roles />
      <CtaBand />
    </Shell>
  );
}

const TOPICS = [['demo', 'Book a demo'], ['pricing', 'Pricing for my school or group'], ['support', 'Support'], ['partnership', 'Partnership'], ['other', 'Something else']];
function ContactForm() {
  const [qs] = useSearchParams();
  const [f, setF] = useState({ topic: TOPICS.some((t) => t[0] === qs.get('topic')) ? qs.get('topic') : 'demo', name: '', email: '', phone: '', organisation: '', role: '', students: '', message: '', website: '' });
  const [state, setState] = useState({ busy: false, done: '', error: '' }); const [openedAt, setOpenedAt] = useState(0);
  useEffect(() => { setOpenedAt(Date.now()); }, []);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault(); setState({ busy: true, done: '', error: '' });
    try { const r = await api.post('/public/contact', { ...f, opened_at: openedAt }); setState({ busy: false, done: r.message || 'Thank you. We will get back to you within one working day.', error: '' }); setF((x) => ({ ...x, name: '', email: '', phone: '', message: '' })); }
    catch (x) { setState({ busy: false, done: '', error: x.message || 'Something went wrong. Please try again.' }); }
  };
  if (state.done) return <div className="st-form st-done" role="status"><Check size={32} aria-hidden="true" /><h2>Message sent</h2><p>{state.done}</p><button type="button" className="st-btn" onClick={() => setState({ busy: false, done: '', error: '' })}>Send another message</button></div>;
  return (
    <form className="st-form" onSubmit={submit} noValidate={false}>
      <div className="st-field"><label htmlFor="c-topic">I would like to</label><select id="c-topic" value={f.topic} onChange={set('topic')}>{TOPICS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div className="st-two">
        <div className="st-field"><label htmlFor="c-name">Your name *</label><input id="c-name" value={f.name} onChange={set('name')} required minLength={2} maxLength={100} autoComplete="name" /></div>
        <div className="st-field"><label htmlFor="c-email">E-mail *</label><input id="c-email" type="email" value={f.email} onChange={set('email')} required maxLength={160} autoComplete="email" /></div>
      </div>
      <div className="st-two">
        <div className="st-field"><label htmlFor="c-phone">Phone</label><input id="c-phone" type="tel" value={f.phone} onChange={set('phone')} maxLength={25} autoComplete="tel" /></div>
        <div className="st-field"><label htmlFor="c-org">School or organisation</label><input id="c-org" value={f.organisation} onChange={set('organisation')} maxLength={150} autoComplete="organization" /></div>
      </div>
      <div className="st-two">
        <div className="st-field"><label htmlFor="c-role">Your role</label><select id="c-role" value={f.role} onChange={set('role')}><option value="">Choose</option>{['Owner / trustee', 'Principal / head', 'Administrator', 'Accountant', 'Teacher', 'Parent', 'Other'].map((r) => <option key={r}>{r}</option>)}</select></div>
        <div className="st-field"><label htmlFor="c-students">Number of students</label><select id="c-students" value={f.students} onChange={set('students')}><option value="">Choose</option>{['Under 300', '300 to 1,000', '1,000 to 3,000', 'More than 3,000'].map((r) => <option key={r}>{r}</option>)}</select></div>
      </div>
      <div className="st-field"><label htmlFor="c-msg">How can we help? *</label><textarea id="c-msg" rows={5} value={f.message} onChange={set('message')} required minLength={10} maxLength={3000} /></div>
      <div className="st-hp" aria-hidden="true"><label>Leave this empty<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} /></label></div>
      {state.error && <p className="st-error" role="alert">{state.error}</p>}
      <button className="st-btn st-btn-primary st-btn-lg" type="submit" disabled={state.busy}>{state.busy ? 'Sending…' : <>Send message <Send size={16} aria-hidden="true" /></>}</button>
      <p className="st-muted st-small">We use these details only to reply to you. See our <Link to="/privacy">privacy policy</Link>.</p>
    </form>
  );
}

function Contact({ page }) {
  return (
    <Shell page={page}>
      <section className="st-pagehead"><div className="st-wrap"><nav className="st-crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link> / <span>Contact</span></nav>
        <h1>Book a demo or ask us anything</h1><p className="st-lead">Tell us about your school or group. We reply within one working day.</p></div></section>
      <section className="st-sec"><div className="st-wrap st-contact">
        <ContactForm />
        <aside className="st-aside">
          <h2>What happens next</h2>
          <ol className="st-steps st-steps-v"><li><span className="st-num">1</span><div><h3>We read your message</h3><p>A real person reviews every enquiry.</p></div></li><li><span className="st-num">2</span><div><h3>A short demo</h3><p>We show the screens your school will use, with sample data.</p></div></li><li><span className="st-num">3</span><div><h3>Plan your setup</h3><p>We help you set up classes, fees and logins.</p></div></li></ol>
          <p className="st-muted">Already a VIDYORA school? <a href="/login">Sign in</a>. Parents can <a href="/apply">apply for admission</a> or <a href="/apply/track">track an application</a>.</p>
        </aside>
      </div></section>
    </Shell>
  );
}

function Privacy({ page }) {
  return (
    <Shell page={page}>
      <section className="st-pagehead"><div className="st-wrap"><nav className="st-crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link> / <span>Privacy</span></nav><h1>Privacy policy</h1><p className="st-lead">Last updated {PRIVACY_UPDATED}.</p></div></section>
      <section className="st-sec"><div className="st-wrap st-prose">{PRIVACY.map(([h, t]) => <div key={h}><h2>{h}</h2><p>{t}</p></div>)}<p>Questions about this policy? Use the <Link to="/contact?topic=other">contact form</Link>.</p></div></section>
    </Shell>
  );
}

/** The public website: routes for the pre-rendered pages. */
export default function SiteApp() {
  const comp = { '/': Home, '/features': Features, '/contact': Contact, '/privacy': Privacy };
  return (
    <Routes>
      {PAGES.map((p) => { const C = comp[p.path]; return <Route key={p.path} path={p.path} element={<C page={p} />} />; })}
      <Route path="*" element={<Home page={pageFor('/')} />} />
    </Routes>
  );
}
