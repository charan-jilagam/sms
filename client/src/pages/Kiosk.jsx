import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, LogIn, LogOut, ScanFace, XCircle } from 'lucide-react';
import FaceCapture from '../components/FaceCapture.jsx';
import { Alert, Button, Input } from '../components/ui.jsx';
import { clock, hm } from '../lib/format.js';

const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* ignore */ } return ''; };

/** Wall-mounted tablet at the gate: staff look at the camera and are checked in or out. Needs the device key (Staff attendance > Face attendance setup). */
export default function Kiosk() {
  const [school, setSchool] = useState(store('vidyora_kiosk_school')); const [key, setKey] = useState(store('vidyora_kiosk_key')); const [ready, setReady] = useState(!!(store('vidyora_kiosk_key') && store('vidyora_kiosk_school'))); const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false); const [res, setRes] = useState(null); const timer = useRef(null);
  const show = (r) => { setRes(r); clearTimeout(timer.current); timer.current = setTimeout(() => setRes(null), 6000); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const headers = useCallback(() => ({ 'X-School': school.trim().toLowerCase(), 'X-Device-Key': key.trim() }), [school, key]);
  const guide = useCallback(async (blob, w, h) => {
    const fd = new FormData(); fd.append('image', blob, 'f.jpg'); fd.append('w', w); fd.append('h', h);
    const r = await fetch('/api/biometric/device/guide', { method: 'POST', headers: headers(), body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `The face check answered ${r.status}`);
    return j;
  }, [headers]);
  const send = async (blob) => {
    setBusy(true);
    try {
      const fd = new FormData(); fd.append('image', blob, 'face.jpg');
      const r = await fetch('/api/biometric/device/punch-face', { method: 'POST', headers: headers(), body: fd });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { setReady(false); store('vidyora_kiosk_key', ''); show({ error: 'This device key is not valid. Ask the office for a new one.' }); return; }
      show(r.ok ? j : { error: j.error || `Something went wrong (${r.status})` });
    } catch { show({ error: 'Cannot reach the server. Check the internet connection.' }); } finally { setBusy(false); }
  };
  const connect = (e) => { e.preventDefault(); if (remember) { store('vidyora_kiosk_school', school.trim().toLowerCase()); store('vidyora_kiosk_key', key.trim()); } setReady(true); };
  const forget = () => { store('vidyora_kiosk_key', ''); setKey(''); setReady(false); };
  return (
    <div className="kiosk">
      <div className="kiosk-card">
        <div className="row" style={{ justifyContent: 'center', gap: 10 }}><ScanFace size={28} /><h1 style={{ margin: 0 }}>Staff attendance</h1></div>
        {!ready ? (
          <form className="stack" onSubmit={connect}>
            <p className="muted center">Enter the school code and the device key from Staff attendance, Face attendance setup.</p>
            <Input label="School code" value={school} onChange={setSchool} required autoComplete="off" /><Input label="Device key" type="password" value={key} onChange={setKey} required autoComplete="off" />
            <label className="row small"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember on this tablet</label><Button variant="primary" type="submit">Start</Button>
          </form>
        ) : (
          <>
            <FaceCapture autoStart guide={guide} cooldownMs={4000} requireLeave onCapture={send} busy={busy} actionLabel="Check in / out" />
            {res && (res.error ? <Alert tone="bad"><XCircle size={18} style={{ verticalAlign: -4 }} /> {res.error}</Alert>
              : <div className={`kiosk-result ${res.late ? 'late' : 'ok'}`}>{res.kind === 'in' ? <LogIn size={34} /> : <LogOut size={34} />}<div><div style={{ fontSize: 24, fontWeight: 800 }}>{res.employee?.name || res.employee}</div>
                <div>{res.message} · {clock(res.at)}</div>{res.kind === 'out' && res.worked_minutes != null && <div className="small">Worked today: {hm(res.worked_minutes)}</div>}</div><CheckCircle2 size={28} style={{ marginLeft: 'auto' }} /></div>)}
            <div className="center"><button type="button" className="link-btn small" onClick={forget}>Change device key</button></div>
          </>
        )}
      </div>
    </div>
  );
}
