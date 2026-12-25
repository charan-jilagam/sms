import { Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Menu, Bell, Moon, Sun, LogOut, KeyRound, CheckCheck, Building2, AlarmClock, ArrowLeft } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { NAV, resolveLink } from '../lib/nav.js';
import { api } from '../lib/api.js';
import { ago, ROLE_LABEL } from '../lib/format.js';
import { useInterval, useLocalState } from '../lib/hooks.js';
import { Avatar, Button, Loading } from './ui.jsx';
import { ChildBar, useChild } from '../lib/child.jsx';
import { useFeatures } from '../lib/features.jsx';
import { LogoMark, Logo } from './Logo.jsx';
import BroadcastPopup from './BroadcastPopup.jsx';

function Bell_() {
  const { unread, setUnread, user } = useAuth();
  const [open, setOpen] = useState(false); const [rows, setRows] = useState([]); const ref = useRef(null); const nav = useNavigate();
  const load = async () => { try { const r = await api.get('/notifications'); setRows(r.rows.slice(0, 8)); setUnread(r.unread); } catch { /* ignore */ } };
  useEffect(() => { const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false); document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  useInterval(() => api.get('/auth/me').then((r) => setUnread(r.unread)).catch(() => {}), 45000);
  const toggle = () => { setOpen(!open); if (!open) load(); };
  const readAll = async () => { await api.post('/notifications/read', { all: true }); load(); };
  const go = async (n) => { if (!n.is_read) await api.post('/notifications/read', { ids: [n.id] }); setOpen(false); const to = resolveLink(n.link, user.role); if (to) nav(to); load(); };
  return (
    <div className="bell" ref={ref} style={{ position: 'relative' }}>
      <button className="btn btn-icon" onClick={toggle} aria-label="Notifications"><Bell size={18} />{unread > 0 && <span className="count">{unread > 99 ? '99+' : unread}</span>}</button>
      {open && (
        <div className="dropdown">
          <div className="row between" style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)' }}><b>Notifications</b><button className="btn btn-sm btn-ghost" onClick={readAll}><CheckCheck /> Mark all read</button></div>
          {rows.length === 0 && <div className="empty" style={{ padding: 28 }}>You are all caught up.</div>}
          {rows.map((n) => <div key={n.id} className={`notif ${n.is_read ? '' : 'unread'}`} onClick={() => go(n)}><span className="dot" style={{ marginTop: 7, opacity: n.is_read ? 0 : 1 }} /><div><b style={{ fontSize: 13.5 }}>{n.title}</b>{n.body && <div className="muted small">{n.body}</div>}<div className="muted small">{ago(n.created_at)}</div></div></div>)}
          <div style={{ padding: 10, textAlign: 'center' }}><button className="btn btn-sm btn-ghost" onClick={() => { setOpen(false); nav('/notifications'); }}>View all</button></div>
        </div>
      )}
    </div>
  );
}

/** Admin pop-up: a staff member checked in more than the grace minutes after their shift started. */
function LateAlerts() {
  const nav = useNavigate(); const [rows, setRows] = useState([]); const [hidden, setHidden] = useState([]);
  const poll = async () => { try { const r = await api.get('/hr/alerts?unacked=1'); setRows(r.rows || []); } catch { /* not allowed / offline: stay quiet */ } };
  useEffect(() => { poll(); }, []);
  useInterval(poll, 30000);
  const show = rows.filter((a) => !hidden.includes(a.id));
  if (!show.length) return null;
  const ack = async (a) => { setHidden((h) => [...h, a.id]); try { await api.post(`/hr/alerts/${a.id}/ack`, {}); } catch { /* it will reappear on the next poll */ } };
  const ackAll = async () => { setHidden((h) => [...h, ...show.map((a) => a.id)]); try { await api.post('/hr/alerts/ack-all', {}); } catch { /* ignore */ } };
  return (
    <div className="late-pop" role="alertdialog" aria-live="assertive" aria-label="Late arrivals">
      <div className="late-h"><AlarmClock size={18} /><b>{show.length === 1 ? 'Staff member is late' : `${show.length} staff members are late`}</b></div>
      <div className="late-list">{show.slice(0, 5).map((a) => <div key={a.id} className="late-item"><div><b>{a.name}</b><div className="small muted">{a.message}</div></div><button className="btn btn-sm" onClick={() => ack(a)}>OK</button></div>)}</div>
      {show.length > 5 && <div className="small muted" style={{ padding: '0 14px' }}>and {show.length - 5} more</div>}
      <div className="row" style={{ padding: 12, justifyContent: 'space-between' }}><button className="btn btn-sm btn-ghost" onClick={() => nav('/staff-attendance')}>Open attendance</button>{show.length > 1 && <button className="btn btn-sm btn-primary" onClick={ackAll}>Acknowledge all</button>}</div>
    </div>
  );
}

function BranchPicker() {
  const { user, branches, branch, chooseBranch } = useAuth();
  const canPick = ['admin', 'finance'].includes(user.role) && !user.branch_id;
  if (user.branch_id) { const b = branches.find((x) => x.id === user.branch_id); return b ? <span className="chip on"><Building2 size={14} />{b.name}</span> : null; }
  if (!canPick || branches.length < 2) return null;
  return (
    <label className="branch-pick" title="Branch">
      <Building2 size={16} />
      <select className="input" value={branch} onChange={(e) => chooseBranch(e.target.value)} aria-label="Branch">
        <option value="">All branches</option>
        {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </label>
  );
}

export default function Layout() {
  const { user, logout, settings, school, visiting, backToGroup, branch } = useAuth();
  const [open, setOpen] = useState(false); const loc = useLocation(); const nav = useNavigate();
  const [theme, setTheme] = useLocalState('erp_theme', 'light');
  const [menu, setMenu] = useState(false); const mref = useRef(null);
  const { child } = useChild();
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => setOpen(false), [loc.pathname]);
  // Remember where this account was, so reopening the ERP can resume there (see HomeOrResume in App.jsx).
  useEffect(() => { try { if (loc.pathname !== '/') localStorage.setItem(`erp_last_path:${user.id}`, loc.pathname + loc.search); } catch { /* ignore */ } }, [loc.pathname, loc.search, user.id]);
  // Keep the sidebar scroll position across page changes and reloads.
  const navRef = useRef(null);
  useEffect(() => {
    const el = navRef.current; if (!el) return undefined;
    try { const y = Number(sessionStorage.getItem('erp_nav_scroll')); if (y) el.scrollTop = y; } catch { /* ignore */ }
    const save = () => { try { sessionStorage.setItem('erp_nav_scroll', String(el.scrollTop)); } catch { /* ignore */ } };
    el.addEventListener('scroll', save, { passive: true });
    return () => el.removeEventListener('scroll', save);
  }, []);
  useEffect(() => { const h = (e) => mref.current && !mref.current.contains(e.target) && setMenu(false); document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  const feats = useFeatures();
  // Only the screens the group owner switched on for this school; a group left with no screens disappears.
  const groups = (NAV[user.role] || []).map((g) => ({ ...g, items: g.items.filter((it) => feats.pathOn(it.to)) })).filter((g) => g.items.length);
  const family = user.role === 'parent' || user.role === 'student';
  return (
    <div className="app">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">{user.role === 'superadmin' ? <LogoMark size={42} /> : settings.logo_url ? <img className="brand-img" src={settings.logo_url} alt="" /> : <LogoMark size={42} />}<div><b>{user.role === 'superadmin' ? 'VIDYORA' : (settings.school_name || school?.name || 'VIDYORA')}</b><small>{user.role === 'superadmin' ? 'Group console' : `${ROLE_LABEL[user.role]} portal`}</small></div></div>
        <nav className="nav" aria-label="Main" ref={navRef}>
          {groups.map((g) => (
            <div className="nav-group" key={g.group}><h6>{g.group}</h6>
              {g.items.map((it) => <NavLink key={it.to + it.label} to={it.to} end={it.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><it.icon />{it.label}</NavLink>)}
            </div>))}
        </nav>
        <div className="side-foot small">{user.role === 'superadmin' ? <div className="powered"><Logo variant="icon" height={20} /> VIDYORA group console</div> : <div className="stack" style={{ gap: 6 }}><span style={{ opacity: .75 }}>Academic year {settings.academic_year || ''}</span><div className="powered"><img src="/vidyora-icon.png" alt="" /> Powered by VIDYORA</div></div>}</div>
      </aside>
      <div className={`scrim ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
      <div className="main">
        <header className="topbar">
          <button className="btn btn-icon menu-btn" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={18} /></button>
          <div className="grow">{family && child && <span className="small muted">Showing <b style={{ color: 'var(--text)' }}>{child.name}</b> · {child.class_label || 'No class'}</span>}</div>
          <button className="btn btn-icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Toggle theme">{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
          <BranchPicker />
          {user.role !== 'superadmin' && <Bell_ />}
          <div style={{ position: 'relative' }} ref={mref}>
            <button className="btn" style={{ padding: '5px 12px 5px 6px' }} onClick={() => setMenu(!menu)}><Avatar name={user.name} size="sm" /><span style={{ maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name}</span></button>
            {menu && <div className="dropdown" style={{ width: 230 }}>
              <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)' }}><b>{user.name}</b><div className="muted small">{user.email || user.mobile}</div></div>
              <button className="notif" style={{ width: '100%', border: 0, background: 'none', color: 'inherit', font: 'inherit', textAlign: 'left' }} onClick={() => { setMenu(false); nav('/profile'); }}><KeyRound size={16} /> Profile & password</button>
              <button className="notif" style={{ width: '100%', border: 0, background: 'none', color: 'var(--bad)', font: 'inherit', textAlign: 'left' }} onClick={logout}><LogOut size={16} /> Sign out</button>
            </div>}
          </div>
        </header>
        <main className="content">
          {visiting && <div className="visit-bar"><span>You are viewing <b>{school?.name || 'a school'}</b> as its administrator.</span><Button size="sm" icon={ArrowLeft} onClick={backToGroup}>Back to group</Button></div>}
          {family && <ChildBar />}<Suspense key={branch} fallback={<Loading />}><Outlet /></Suspense>
        </main>
        {user.role === 'admin' && feats.has('staff_attendance') && <LateAlerts />}
        {user.role !== 'superadmin' && <BroadcastPopup />}
      </div>
    </div>
  );
}
