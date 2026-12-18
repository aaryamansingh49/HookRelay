import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, MailCheck, RefreshCw, AlertCircle, Info } from 'lucide-react';
import { api } from '../lib/api.js';
import { Brand } from '../components/Layout.jsx';

const RESEND_SECONDS = 60;

export default function ForgotPasswordPage() {
  const location = useLocation();
  const [email, setEmail] = useState(location.state?.email || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => { document.title = 'Reset password · HookRelay'; }, []);
  useEffect(() => {
    if (!cooldown) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function send(e) {
    e?.preventDefault();
    setError('');
    if (!/^\S+@\S+\.\S+$/.test(email)) { setError('Enter a valid email'); return; }
    setBusy(true);
    try {
      await api('/api/auth/forgot-password', { method: 'POST', body: { email: email.trim() } });
      setSentTo(email.trim());
      setCooldown(RESEND_SECONDS);
    } catch (err) {
      setError(err.status === 429 ? 'Too many requests. Please wait a few minutes and try again.' : err.message);
    } finally { setBusy(false); }
  }

  return (
    <main className="auth-main" style={{ minHeight: '100%' }}>
      <div className="auth-card">
        <Brand />
        {!sentTo ? (
          <>
            <div>
              <h1 style={{ fontSize: 22 }}>Forgot your password?</h1>
              <p className="muted" style={{ marginTop: 4 }}>Enter your account email and we’ll send you a link to set a new one.</p>
            </div>
            <form onSubmit={send} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field">
                <label htmlFor="fp-email">Email</label>
                <input id="fp-email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(''); }} aria-invalid={Boolean(error)} aria-describedby={error ? 'fp-err' : undefined} autoFocus />
                {error && <span id="fp-err" className="error-text" role="alert"><AlertCircle aria-hidden style={{ width: 13, height: 13 }} />{error}</span>}
              </div>
              <button className="btn btn-primary" type="submit" disabled={busy} style={{ minHeight: 40 }}>
                {busy && <RefreshCw className="spin" aria-hidden />}Send reset link
              </button>
            </form>
          </>
        ) : (
          <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <span className="success-icon"><MailCheck aria-hidden /></span>
            <div>
              <h1 style={{ fontSize: 22 }}>Check your email</h1>
              <p className="muted" style={{ marginTop: 6 }}>
                If an account exists for <strong style={{ color: 'var(--color-foreground)' }}>{sentTo}</strong>, we’ve sent a reset link. It expires in 30 minutes.
              </p>
            </div>
            <div className="banner banner-info">
              <Info aria-hidden />
              <span><strong>Don’t see the email?</strong> Check your <strong>Spam / Junk</strong> folder. If it’s there, mark it as “Not spam”.</span>
            </div>
            <button className="btn" onClick={() => send()} disabled={busy || cooldown > 0}>
              {busy && <RefreshCw className="spin" aria-hidden />}{cooldown > 0 ? `Resend link in ${cooldown}s` : 'Resend link'}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => { setSentTo(''); setCooldown(0); }} style={{ alignSelf: 'flex-start' }}>Use a different email</button>
          </div>
        )}
        <Link to="/login" className="auth-link row" style={{ width: 'fit-content' }}><ArrowLeft aria-hidden style={{ width: 14, height: 14 }} />Back to sign in</Link>
      </div>
    </main>
  );
}
