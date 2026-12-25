import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getBranch, getSchool, getToken, setBranch, setSchool, setToken } from './api.js';
import { setCurrency } from './format.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

const OWNER_KEY = 'vidyora_owner_token';
const keep = (k, v) => { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch { /* ignore */ } };
const kept = (k) => { try { return sessionStorage.getItem(k) || ''; } catch { return ''; } };

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [school, setSchoolInfo] = useState(null);          // { code, name } of the signed-in school
  const [settings, setSettings] = useState({});
  const [branches, setBranches] = useState([]);
  const [branch, setBranchState] = useState(getBranch());  // '' = every branch
  const [unread, setUnread] = useState(0);
  const [booting, setBooting] = useState(!!getToken());
  const [notice, setNotice] = useState('');
  const [visiting, setVisiting] = useState(!!kept(OWNER_KEY));

  const loadBranches = useCallback(async () => {
    try { const b = await api.get('/branches'); setBranches(b.rows || []); } catch { setBranches([]); }
  }, []);

  const load = useCallback(async () => {
    try {
      const me = await api.get('/auth/me'); setUser(me.user); setUnread(me.unread || 0); setSchoolInfo(me.school || null);
      if (me.user.role === 'superadmin') { setSettings({}); setBranches([]); return; }
      const s = await api.get('/system/settings'); setSettings(s); setCurrency(s.currency);
      await loadBranches();
    } catch { setToken(null); setUser(null); }
    finally { setBooting(false); }
  }, [loadBranches]);

  useEffect(() => { if (getToken()) load(); }, [load]);
  useEffect(() => {
    const out = (e) => { setToken(null); setUser(null); keep(OWNER_KEY, ''); setVisiting(false); if (e.detail) setNotice(e.detail); };
    const reset = () => setBranchState('');
    window.addEventListener('erp:logout', out); window.addEventListener('vidyora:branch-reset', reset);
    return () => { window.removeEventListener('erp:logout', out); window.removeEventListener('vidyora:branch-reset', reset); };
  }, []);

  const value = useMemo(() => ({
    user, school, settings, branches, branch, unread, booting, notice, visiting, setUnread, setUser,
    login: async (identifier, password, schoolCode) => {
      if (schoolCode !== undefined) setSchool(schoolCode || '');
      const r = await api.post('/auth/login', { identifier, password, ...(schoolCode ? { school: schoolCode } : {}) });
      setBranch(''); setBranchState(''); setToken(r.token); setNotice(''); await load(); return r.user;
    },
    logout: () => { setToken(null); setUser(null); setBranch(''); setBranchState(''); keep(OWNER_KEY, ''); setVisiting(false); },
    /** Group owner opens a school as its administrator (keeps the owner token so "Back to group" works). */
    enterSchool: async (code) => {
      const owner = getToken(); const r = await api.post(`/platform/schools/${encodeURIComponent(code)}/enter`, {});
      keep(OWNER_KEY, owner); setVisiting(true); setBranch(''); setBranchState(''); setToken(r.token); setBooting(true); await load();
    },
    backToGroup: async () => { const t = kept(OWNER_KEY); keep(OWNER_KEY, ''); setVisiting(false); setBranch(''); setBranchState(''); setToken(t || null); setBooting(true); await load(); },
    /** '' means every branch. The page data is reloaded by the caller (a key on the router outlet does it). */
    chooseBranch: (id) => { const v = id ? String(id) : ''; setBranch(v); setBranchState(v); },
    refreshUnread: async () => { try { const r = await api.get('/auth/me'); setUnread(r.unread); } catch { /* ignore */ } },
    reloadSettings: async () => { const s = await api.get('/system/settings'); setSettings(s); setCurrency(s.currency); },
    reloadBranches: loadBranches,
  }), [user, school, settings, branches, branch, unread, booting, notice, visiting, load, loadBranches]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export { getSchool };
