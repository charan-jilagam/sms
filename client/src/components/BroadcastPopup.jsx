import { useEffect, useRef, useState } from 'react';
import { Megaphone, X, AlertTriangle } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useInterval } from '../lib/hooks.js';
import { Button } from './ui.jsx';

const KEY = (uid) => `vidyora_bc_seen:${uid}`;
const readSeen = (uid) => { try { return JSON.parse(localStorage.getItem(KEY(uid))) || []; } catch { return []; } };
const hoursLeft = (exp) => Math.max(0, Math.round((new Date(`${exp.replace(' ', 'T')}Z`) - Date.now()) / 36e5));

/** Flyers, short videos and important notices the group owner shares with every school for a day. Each person closes each one once. */
export default function BroadcastPopup() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]); const [seen, setSeen] = useState(() => readSeen(user.id)); const [src, setSrc] = useState(''); const urlRef = useRef('');
  const load = () => api.get('/broadcasts/active').then((r) => setRows(r.rows || [])).catch(() => {});
  useEffect(() => { load(); }, []);                       // eslint-disable-line react-hooks/exhaustive-deps
  useInterval(load, 10 * 60 * 1000);
  const queue = rows.filter((b) => !seen.includes(b.id)); const cur = queue[0];
  useEffect(() => {
    let dead = false; setSrc('');
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = ''; }
    if (cur?.has_media) api.blob(`/broadcasts/${cur.id}/media`).then((b) => { if (dead) return; urlRef.current = URL.createObjectURL(b); setSrc(urlRef.current); }).catch(() => {});
    return () => { dead = true; };
  }, [cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);
  if (!cur) return null;
  const close = () => { const next = [...seen, cur.id].slice(-200); setSeen(next); try { localStorage.setItem(KEY(user.id), JSON.stringify(next)); } catch { /* ignore */ } };
  const h = hoursLeft(cur.expires_at);
  return (
    <div className="bc-pop" role="dialog" aria-modal="true" aria-label={cur.title} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className={`bc-card ${cur.priority === 'important' ? 'bc-imp' : ''}`}>
        {cur.kind === 'flyer' && src && <img src={src} alt={cur.title} />}
        {cur.kind === 'video' && (src ? <video src={src} autoPlay muted loop playsInline controls /> : <div className="skeleton" style={{ height: 220 }} />)}
        <div className="bc-b">
          <div className="row between"><span className="bc-from">{cur.priority === 'important' ? <><AlertTriangle size={13} style={{ verticalAlign: -2 }} /> Important notice from VIDYORA</> : <><Megaphone size={13} style={{ verticalAlign: -2 }} /> From VIDYORA</>}</span><button className="btn btn-icon btn-sm" aria-label="Close" onClick={close}><X size={16} /></button></div>
          <h3 style={{ fontSize: 20, margin: '6px 0' }}>{cur.title}</h3>
          {cur.body && <p style={{ margin: '0 0 10px', whiteSpace: 'pre-wrap' }}>{cur.body}</p>}
          <div className="row between"><span className="small muted">{h > 0 ? `Shown for about ${h} more hour${h === 1 ? '' : 's'}` : 'Ending soon'}{queue.length > 1 ? ` · ${queue.length - 1} more` : ''}</span><Button variant="primary" onClick={close} autoFocus>{queue.length > 1 ? 'Next' : 'Got it'}</Button></div>
        </div>
      </div>
    </div>
  );
}
