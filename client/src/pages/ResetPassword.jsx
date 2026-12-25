import { useState } from 'react';
import { Link, useSearchParams, useLocation } from 'react-router-dom';
import { GraduationCap, KeyRound, MailCheck } from 'lucide-react';
import { api, setSchool } from '../lib/api.js';
import { Alert, Button, Input } from '../components/ui.jsx';

/** Public page for /forgot-password (ask for a reset link) and /reset-password?token=… (choose a new password). */
export default function ResetPassword() {
  const loc = useLocation();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const schoolParam = (params.get('school') || '').toLowerCase();
  if (schoolParam) setSchool(schoolParam);   // the e-mailed link names the school; the request carries it in X-School
  const isReset = loc.pathname === '/reset-password';

  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');

  const askForLink = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { const r = await api.post('/auth/forgot-password', { email }); setDone(r.message); }
    catch (x) { setErr(x.message); }
    finally { setBusy(false); }
  };
  const choose = async (e) => {
    e.preventDefault(); setErr('');
    if (pw !== pw2) { setErr('The two passwords do not match.'); return; }
    setBusy(true);
    try { const r = await api.post('/auth/reset-password', { token, new_password: pw }); setDone(r.message); }
    catch (x) { setErr(x.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="auth">
      <section className="auth-hero">
        <div className="row" style={{ gap: 12 }}><div className="brand-logo"><GraduationCap color="#fff" /></div><b style={{ fontSize: 18 }}>VIDYORA</b></div>
        <div>
          <h1>{isReset ? 'Choose a new password.' : 'Forgot your password?'}</h1>
          <p>{isReset ? 'Links expire after 30 minutes and work only once.' : 'We will e-mail you a link to set a new one. Nothing changes until you open it.'}</p>
        </div>
        <small style={{ opacity: .6 }}>Accounts without an e-mail address are reset by the school office.</small>
      </section>
      <section className="auth-form">
        <div className="auth-card stack" style={{ gap: 18 }}>
          <div className="row" style={{ gap: 10 }}>{done ? <MailCheck size={26} /> : <KeyRound size={26} />}<h2 style={{ fontSize: 24, fontWeight: 800, margin: 0 }}>{isReset ? 'Reset password' : 'Reset link'}</h2></div>
          {err && <Alert tone="bad">{err}</Alert>}
          {done && <Alert tone="ok">{done}</Alert>}
          {done ? (
            <Link to="/" className="btn btn-primary" style={{ textAlign: 'center' }}>Back to sign in</Link>
          ) : isReset ? (
            !token ? <Alert tone="bad">This link is incomplete. Open the link from your e-mail again, or request a new one.</Alert> : (
              <form className="stack" onSubmit={choose}>
                <Input label="New password (8+ characters)" type="password" value={pw} onChange={setPw} autoComplete="new-password" required minLength={8} />
                <Input label="Repeat new password" type="password" value={pw2} onChange={setPw2} autoComplete="new-password" required minLength={8} />
                <Button variant="primary" loading={busy} type="submit">Save new password</Button>
              </form>
            )
          ) : (
            <form className="stack" onSubmit={askForLink}>
              <Input label="Account e-mail" type="email" value={email} onChange={setEmail} autoComplete="email" required autoFocus />
              <Button variant="primary" loading={busy} type="submit">Send reset link</Button>
            </form>
          )}
          {!done && <Link to="/" className="small" style={{ textAlign: 'center' }}>Back to sign in</Link>}
        </div>
      </section>
    </div>
  );
}
