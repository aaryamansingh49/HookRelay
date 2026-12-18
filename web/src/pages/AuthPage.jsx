import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowDown, Database, RotateCw, Send, ShieldCheck, AlertCircle, RefreshCw } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { Brand } from '../components/Layout.jsx';
import { PasswordInput } from '../components/PasswordInput.jsx';

export default function AuthPage() {
  const { user, login, register } = useAuth();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;
  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };

  function validate() {
    const e = {};
    if (mode === 'register' && !form.name.trim()) e.name = 'Name is required';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Enter a valid email';
    if (mode === 'register' && form.password.length < 8) e.password = 'Use at least 8 characters';
    if (mode === 'login' && !form.password) e.password = 'Password is required';
    setErrors(e);
    return !Object.keys(e).length;
  }

  async function submit(e) {
    e.preventDefault();
    setFormError('');
    if (!validate()) return;
    setBusy(true);
    try {
      if (mode === 'login') await login(form.email, form.password);
      else await register(form.name, form.email, form.password);
    } catch (err) {
      setErrors(err.fields || {});
      setFormError(err.message);
    } finally { setBusy(false); }
  }

  const field = (key, label, type, autoComplete) => {
    const props = {
      id: `auth-${key}`, value: form[key], onChange: set(key), autoComplete,
      'aria-invalid': Boolean(errors[key]), 'aria-describedby': errors[key] ? `auth-${key}-err` : undefined,
    };
    return (
      <div className="field">
        <div className="row">
          <label htmlFor={props.id} style={{ flex: 1 }}>{label}</label>
          {type === 'password' && mode === 'login' && (
            <Link to="/forgot-password" state={{ email: form.email }} className="auth-link">Forgot password?</Link>
          )}
        </div>
        {type === 'password' ? <PasswordInput {...props} /> : <input className="input" type={type} {...props} />}
        {errors[key] && <span id={`auth-${key}-err`} className="error-text">{errors[key]}</span>}
      </div>
    );
  };

  const steps = [
    [Send, 'Stripe / Razorpay / GitHub  →  /hook/:slug'],
    [Database, 'Saved instantly, 200 OK in milliseconds'],
    [ShieldCheck, 'HMAC signature verified'],
    [RotateCw, 'Forwarded with auto-retry + 1-click replay'],
  ];

  return (
    <div className="auth-page">
      <aside className="auth-aside">
        <Brand />
        <h1>Catch, inspect and replay every webhook.</h1>
        <p className="muted" style={{ maxWidth: 440 }}>Postman sends requests. HookRelay receives them — so you can see exactly what Razorpay, Stripe or GitHub sent, and never lose one when your server is down.</p>
        <div className="flow" aria-label="How it works">
          {steps.map(([Icon, text], i) => (
            <div key={text}>
              <div className="flow-step"><Icon aria-hidden />{text}</div>
              {i < steps.length - 1 && <ArrowDown aria-hidden style={{ width: 14, height: 14, margin: '6px 0 0 14px', color: 'var(--color-subtle-foreground)' }} />}
            </div>
          ))}
        </div>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          <div>
            <h2 style={{ fontSize: 22 }}>{mode === 'login' ? 'Sign in' : 'Create your account'}</h2>
            <p className="muted" style={{ marginTop: 4 }}>{mode === 'login' ? 'Welcome back.' : 'Free, takes 10 seconds.'}</p>
          </div>
          <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {formError && <div className="banner banner-warn" role="alert"><AlertCircle aria-hidden />{formError}</div>}
            {mode === 'register' && field('name', 'Name', 'text', 'name')}
            {field('email', 'Email', 'email', 'email')}
            {field('password', 'Password', 'password', mode === 'login' ? 'current-password' : 'new-password')}
            <button className="btn btn-primary" type="submit" disabled={busy} style={{ minHeight: 40 }}>
              {busy && <RefreshCw className="spin" aria-hidden />}{mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>
          <p className="muted" style={{ fontSize: 13 }}>
            {mode === 'login' ? 'New here? ' : 'Already have an account? '}
            <button className="btn btn-ghost btn-sm" style={{ color: 'var(--color-accent)', padding: '0 4px' }} onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErrors({}); setFormError(''); }}>
              {mode === 'login' ? 'Create an account' : 'Sign in'}
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}
