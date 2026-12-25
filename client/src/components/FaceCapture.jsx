import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, RefreshCw, Upload } from 'lucide-react';
import { Alert, Button } from './ui.jsx';

const HOLD = 2;               // good frames in a row before the picture is taken
const GUIDE_WIDTH = 480;      // guidance frames are small so they upload fast

/** A downsized JPEG of the current video frame, for the face-position check. */
const guideFrame = (v) => new Promise((resolve) => {
  const w = Math.min(GUIDE_WIDTH, v.videoWidth), h = Math.round(v.videoHeight * (w / v.videoWidth));
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(v, 0, 0, w, h);
  c.toBlob((blob) => resolve(blob ? { blob, w, h } : null), 'image/jpeg', 0.7);
});

/**
 * Camera with automatic capture.
 *   guide(blob, w, h) -> { ready, hint }   asks the face service where the face is. When given, the picture is taken
 *                                          by itself after a few steady, well-placed frames (like the face-recognition app).
 *   paused                                 stop auto-capture from outside (for example, enough photos already).
 *   oneShot                                capture once, then wait for "Scan again".
 *   cooldownMs                             pause after each automatic capture.
 *   requireLeave                          after a capture, wait until the face leaves the picture (gate tablet: nobody is scanned twice).
 *   resetKey                               change it to arm a one-shot camera again (for example after a failed punch).
 * A file picker is the fallback when the camera is blocked or the page is not on https/localhost.
 */
export default function FaceCapture({ onCapture, busy, actionLabel = 'Capture', autoStart = false, guide, paused = false, oneShot = false, cooldownMs = 3000, resetKey, requireLeave = false, children }) {
  const video = useRef(null); const stream = useRef(null); const file = useRef(null);
  const [on, setOn] = useState(false); const [err, setErr] = useState('');
  const [hint, setHint] = useState(''); const [progress, setProgress] = useState(0); const [trouble, setTrouble] = useState('');
  const [armed, setArmed] = useState(true); const [cool, setCool] = useState(false);
  const guideRef = useRef(guide); guideRef.current = guide;
  const captureRef = useRef(onCapture); captureRef.current = onCapture;
  const coolTimer = useRef(null); const mustLeave = useRef(false);
  const auto = !!guide;
  useEffect(() => { setArmed(true); }, [resetKey]);

  const stop = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setOn(false); setHint(''); setProgress(0); }, []);
  const start = async () => {
    setErr(''); setTrouble(''); setArmed(true);
    if (!navigator.mediaDevices?.getUserMedia) { setErr('This browser or connection cannot use the camera. Open the site over https (or localhost), or upload a photo instead.'); return; }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      setOn(true); requestAnimationFrame(() => { if (video.current) { video.current.srcObject = stream.current; video.current.play().catch(() => {}); } });
    } catch (e) { setErr(e?.name === 'NotAllowedError' ? 'Camera permission was denied. Allow the camera for this site, or upload a photo.' : 'No camera could be opened. Upload a photo instead.'); }
  };
  useEffect(() => { if (autoStart) start(); return () => { stop(); clearTimeout(coolTimer.current); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const snap = useCallback(() => new Promise((resolve) => {
    const v = video.current; if (!v?.videoWidth) { setErr('The camera is still starting. Try again in a second.'); resolve(false); return; }
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    c.toBlob((b) => { if (b) captureRef.current(b); resolve(!!b); }, 'image/jpeg', 0.92);
  }), []);

  // Automatic capture loop: look at a small frame about twice a second, take the photo once the face is steady.
  useEffect(() => {
    if (!on || !auto || paused || busy || !armed || cool) return undefined;
    let stopped = false; let good = 0; let fails = 0; let timer;
    const tick = async () => {
      const v = video.current;
      if (v?.videoWidth) {
        const f = await guideFrame(v); if (stopped) return;
        if (f) {
          try {
            const g = await guideRef.current(f.blob, f.w, f.h); if (stopped) return;
            fails = 0; setTrouble('');
            if (mustLeave.current) { if (g.faces === 0) mustLeave.current = false; else { good = 0; setProgress(0); setHint('Next person, please step in'); timer = setTimeout(tick, 500); return; } }
            good = g.ready ? good + 1 : 0; setHint(g.ready ? 'Hold still…' : g.hint || ''); setProgress(Math.min(1, good / HOLD));
            if (good >= HOLD) {
              stopped = true; setProgress(1);
              if (await snap()) {
                setHint('Captured'); setProgress(0); if (requireLeave) mustLeave.current = true;
                if (oneShot) setArmed(false); else { setCool(true); clearTimeout(coolTimer.current); coolTimer.current = setTimeout(() => { setCool(false); setHint(''); }, cooldownMs); }
              } else setCool(false);
              return;
            }
          } catch (e) { if (stopped) return; fails += 1; if (fails >= 3) { setTrouble(e.message || 'The face check is not available.'); setHint(''); setProgress(0); } }
        }
      }
      if (!stopped) timer = setTimeout(tick, fails ? 2500 : 500);
    };
    timer = setTimeout(tick, 600);
    return () => { stopped = true; clearTimeout(timer); };
  }, [on, auto, paused, busy, armed, cool, oneShot, cooldownMs, requireLeave, snap]);

  const ready = progress > 0;
  return (
    <div className="stack" style={{ alignItems: 'center' }}>
      <div className="cam">
        {on ? <video ref={video} playsInline muted /> : <div className="center muted" style={{ display: 'grid', placeItems: 'center', height: '100%', color: '#ddd' }}><div><CameraOff size={34} /><div className="small">Camera is off</div></div></div>}
        {on && <div className={`ring ${ready ? 'good' : ''}`} style={ready ? { '--p': progress } : undefined} />}
        {on && auto && (hint || (!armed && 'Done')) && <div className={`cam-hint ${ready ? 'good' : ''}`} role="status">{!armed ? 'Done' : hint}</div>}
      </div>
      {err && <Alert tone="warn">{err}</Alert>}
      {trouble && <Alert tone="bad">{trouble} You can still press the button to take the photo yourself.</Alert>}
      {on && auto && !trouble && armed && !paused && <div className="muted small center">Look at the camera. The photo is taken automatically when your face is centred and steady.</div>}
      <div className="row" style={{ justifyContent: 'center' }}>
        {!on ? <Button icon={Camera} onClick={start}>Start camera</Button> : <>
          <Button variant={auto && !trouble ? undefined : 'primary'} icon={Camera} loading={busy} onClick={snap}>{auto ? 'Take photo now' : actionLabel}</Button>
          {auto && !armed && <Button variant="primary" icon={RefreshCw} onClick={() => { setArmed(true); setHint(''); }}>Scan again</Button>}
          <Button variant="ghost" onClick={stop}>Stop</Button></>}
        <Button variant="ghost" icon={Upload} disabled={busy} onClick={() => file.current?.click()}>Upload photo</Button>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" capture="user" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onCapture(f); }} />
      </div>
      {children}
    </div>
  );
}
