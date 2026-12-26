import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../lib/auth.jsx';
import { PageHead, Card, Loading } from '../components/ui.jsx';

// The manuals live in docs/user-manual/*.md (one per role) and are bundled lazily, so only the one that is opened is downloaded.
const FILES = import.meta.glob('../../../docs/user-manual/*.md', { query: '?raw', import: 'default' });
const BY_ROLE = { admin: 'admin', teacher: 'teacher', finance: 'finance', parent: 'parent', student: 'student', driver: 'driver', superadmin: 'group-owner' };
const NAMES = { admin: 'Administrator', teacher: 'Teacher', finance: 'Accounts', parent: 'Parent', student: 'Student', driver: 'Driver', superadmin: 'Group owner' };
const fileFor = (role) => Object.keys(FILES).find((k) => k.endsWith(`/${BY_ROLE[role]}.md`));

const inline = (t, k) => {
  const out = []; const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g; let last = 0; let m; let i = 0;
  while ((m = re.exec(t))) {
    if (m.index > last) out.push(t.slice(last, m.index));
    const s = m[0];
    if (s.startsWith('**')) out.push(<strong key={`${k}-${i++}`}>{s.slice(2, -2)}</strong>);
    else if (s.startsWith('`')) out.push(<code key={`${k}-${i++}`}>{s.slice(1, -1)}</code>);
    else { const [, label, href] = s.match(/\[([^\]]+)\]\(([^)]+)\)/); out.push(/^(https?:|\/)/.test(href) ? <a key={`${k}-${i++}`} href={href}>{label}</a> : <span key={`${k}-${i++}`}>{label}</span>); }
    last = m.index + s.length;
  }
  if (last < t.length) out.push(t.slice(last));
  return out;
};

/** Small markdown renderer: headings, paragraphs, bullet and numbered lists. Enough for the manuals, no dependency. */
function Markdown({ text }) {
  const blocks = useMemo(() => {
    const lines = text.split('\n'); const res = []; let list = null; let para = [];
    const flushP = () => { if (para.length) { res.push({ t: 'p', v: para.join(' ') }); para = []; } };
    const flushL = () => { if (list) { res.push(list); list = null; } };
    for (const raw of lines) {
      const l = raw.trimEnd();
      let m;
      if (!l.trim()) { flushP(); flushL(); }
      else if ((m = l.match(/^(#{1,3})\s+(.*)/))) { flushP(); flushL(); res.push({ t: `h${m[1].length}`, v: m[2] }); }
      else if ((m = l.match(/^\s*[-*]\s+(.*)/))) { flushP(); if (!list || list.t !== 'ul') { flushL(); list = { t: 'ul', items: [] }; } list.items.push(m[1]); }
      else if ((m = l.match(/^\s*\d+\.\s+(.*)/))) { flushP(); if (!list || list.t !== 'ol') { flushL(); list = { t: 'ol', items: [] }; } list.items.push(m[1]); }
      else if (l.startsWith('|')) { /* tables are only used in the index file; skipped in-app */ }
      else para.push(l.trim());
    }
    flushP(); flushL(); return res;
  }, [text]);
  return <div className="manual">{blocks.map((b, i) => {
    if (b.t === 'p') return <p key={i}>{inline(b.v, i)}</p>;
    if (b.t === 'ul' || b.t === 'ol') { const L = b.t; return <L key={i}>{b.items.map((x, j) => <li key={j}>{inline(x, `${i}-${j}`)}</li>)}</L>; }
    const H = b.t; return <H key={i}>{inline(b.v, i)}</H>;
  })}</div>;
}

export default function Help() {
  const { user } = useAuth();
  const [text, setText] = useState(null); const [err, setErr] = useState('');
  const key = fileFor(user.role);
  useEffect(() => { setText(null); setErr(''); if (!key) { setErr('No manual is available for your role yet.'); return; } FILES[key]().then(setText).catch(() => setErr('Could not load the manual. Check your connection and try again.')); }, [key]);
  return (
    <>
      <PageHead title="Help & user manual" sub={`The guide for the ${NAMES[user.role] || 'your'} role. Need more help? Ask your school administrator.`} />
      <Card>{err ? <p>{err}</p> : text == null ? <Loading rows={4} /> : <Markdown text={text} />}</Card>
    </>
  );
}
