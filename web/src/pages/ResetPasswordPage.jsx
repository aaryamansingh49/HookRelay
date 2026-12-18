import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Circle, RefreshCw, AlertCircle, LinkIcon } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useToast } from '../lib/toast.jsx';
import { Brand } from '../components/Layout.jsx';
import { PasswordInput } from '../components/PasswordInput.jsx';

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const toast = useToast();
  const { signInWithSession } = useAuth();
  const [valid, setValid] = useState(null); // null = checking
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { document.title = 'Choose a new password · HookRelay'; }, []);
  useEffect(() => {
    if (!token) { setValid(false); return; }
    api(`/api/auth/reset-password/validate?token=${encodeURIComponent(token)}`)
      .then((d) => setValid(d.valid))
      .catch(() => setValid(true)); // network hiccup: let the submit give the real answer
  }, [token]);

  const longEnough = password.length >= 8;
  const matches = confirm.length > 0 && password === confirm;

  async function submit(e) {
    e.preventDefault();
    setFormError('');
    const errs = {};
    if (!longEnough) errs.password = 'Use at least 8 characters';
    if (password !== confirm) errs.confirm = 'Passwords don’t match';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const d = await api('/api/auth/reset-password', { method: 'POST', body: { token, password } });
      signInWithSession(d.token, d.user);
      toast('Password updated. You’re signed in, and other sessions were signed out.');
      navigate('/', { replace: true });
    } catch (err) {
      if (err.status === 400 && !Object.keys(err.fields || {}).length) setValid(false);
      else { setErrors(err.fields || {}); setFormError(err.message); }
    } finally { setBusy(false); }
  }

  return (
    <main className="auth-main" style={{ minHeight: '100%' }}>
      <div className="auth-card">
        <Brand />
        {valid === null && <div role="status" className="muted row"><RefreshCw className="spin" aria-hidden style={{ width: 16, height: 16 }} />Checking your link…</div>}

        {valid === false && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <span className="empty-icon"><LinkIcon aria-hidden /></span>
            <div>
              <h1 style={{ fontSize: 22 }}>This link has expired</h1>
              <p className="muted" style={{ marginTop: 6 }}>Reset links work once and only for 30 minutes. If you asked more than once, only the newest email’s link works.</p>
            </div>
            <Link to="/forgot-password" className="btn btn-primary" style={{ minHeight: 40, textDecoration: 'none' }}>Send a new link</Link>
          </div>
        )}

        {valid === true && (
          <>
            <div>
              <h1 style={{ fontSize: 22 }}>Choose a new password</h1>
              <p className="muted" style={{ marginTop: 4 }}>You’ll be signed in right after, and signed out everywhere else.</p>
            </div>
            <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {formError && <div className="banner banner-warn" role="alert"><AlertCircle aria-hidden />{formError}</div>}
              <div className="field">
                <label htmlFor="rp-password">New password</label>
                <PasswordInput id="rp-password" value={password} onChange={(e) => { setPassword(e.target.value); setErrors((x) => ({ ...x, password: undefined })); }} autoComplete="new-password" aria-invalid={Boolean(errors.password)} aria-describedby="rp-rules" autoFocus />
                {errors.password && <span className="error-text">{errors.password}</span>}
              </div>
              <div className="field">
                <label htmlFor="rp-confirm">Confirm new password</label>
                <PasswordInput id="rp-confirm" value={confirm} onChange={(e) => { setConfirm(e.target.value); setErrors((x) => ({ ...x, confirm: undefined })); }} autoComplete="new-password" aria-invalid={Boolean(errors.confirm)} aria-describedby="rp-rules" />
                {errors.confirm && <span className="error-text">{errors.confirm}</span>}
              </div>
              <ul className="pw-rules" id="rp-rules" aria-label="Password requirements">
                <li className={longEnough ? 'ok' : ''}>{longEnough ? <Check aria-hidden /> : <Circle aria-hidden />}At least 8 characters</li>
                <li className={matches ? 'ok' : ''}>{matches ? <Check aria-hidden /> : <Circle aria-hidden />}Both passwords match</li>
              </ul>
              <button className="btn btn-primary" type="submit" disabled={busy} style={{ minHeight: 40 }}>
                {busy && <RefreshCw className="spin" aria-hidden />}Update password
              </button>
            </form>
          </>
        )}
        <Link to="/login" className="auth-link row" style={{ width: 'fit-content' }}><ArrowLeft aria-hidden style={{ width: 14, height: 14 }} />Back to sign in</Link>
      </div>
    </main>
  );
}
