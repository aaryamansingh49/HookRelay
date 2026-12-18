import { useState } from 'react';
import { Eye, EyeOff, FlaskConical, KeyRound, RefreshCw, AlertCircle } from 'lucide-react';
import { Modal } from './Modal.jsx';
import { CopyButton } from './Copy.jsx';
import { api, API_BASE } from '../lib/api.js';
import { PROVIDERS } from '../lib/format.js';
import { useToast } from '../lib/toast.jsx';

const SECRET_HELP = {
  generic: 'HMAC-SHA256 of the raw body, sent in X-Signature / X-Webhook-Signature (hex or base64, optional "sha256=" prefix).',
  github: 'The secret you entered in GitHub → Settings → Webhooks. Checked against X-Hub-Signature-256.',
  stripe: 'Your endpoint signing secret (whsec_…) from the Stripe dashboard. Checks Stripe-Signature and rejects timestamps older than 5 minutes.',
  razorpay: 'The webhook secret from Razorpay Dashboard → Webhooks. Checked against X-Razorpay-Signature.',
  shopify: 'Your app’s client secret. Checked against X-Shopify-Hmac-Sha256.',
};

function testTargetUrl(mode) {
  const origin = API_BASE || window.location.origin;
  return `${origin}/api/test-target?mode=${mode}`;
}

export function EndpointFormModal({ endpoint, onClose, onSaved }) {
  const editing = Boolean(endpoint);
  const toast = useToast();
  const [form, setForm] = useState({
    name: endpoint?.name ?? '',
    provider: endpoint?.provider ?? 'generic',
    targetUrl: endpoint?.targetUrl ?? '',
    secretKey: endpoint?.secretKey ?? '',
    maxRetries: endpoint?.maxRetries ?? 5,
    timeoutMs: endpoint?.timeoutMs ?? 10000,
  });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [signingSecret, setSigningSecret] = useState(endpoint?.signingSecret);
  const [showSigning, setShowSigning] = useState(false);

  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };

  function validate() {
    const e = {};
    if (!form.name.trim()) e.name = 'Give this endpoint a name';
    if (form.targetUrl && !/^https?:\/\/.+/i.test(form.targetUrl.trim())) e.targetUrl = 'Must start with http:// or https://';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit(e) {
    e.preventDefault();
    setFormError('');
    if (!validate()) return;
    setBusy(true);
    const body = { ...form, targetUrl: form.targetUrl.trim() || null, secretKey: form.secretKey.trim() || null, maxRetries: Number(form.maxRetries), timeoutMs: Number(form.timeoutMs) };
    try {
      const d = editing
        ? await api(`/api/endpoints/${endpoint.id}`, { method: 'PATCH', body })
        : await api('/api/endpoints', { method: 'POST', body });
      toast(editing ? 'Endpoint saved' : 'Endpoint created — copy the ingest URL to start receiving');
      onSaved(d.endpoint);
    } catch (err) {
      setErrors(err.fields || {});
      setFormError(Object.keys(err.fields || {}).length ? '' : err.message);
    } finally {
      setBusy(false);
    }
  }

  async function rotate() {
    try {
      const d = await api(`/api/endpoints/${endpoint.id}`, { method: 'PATCH', body: { rotateSigningSecret: true } });
      setSigningSecret(d.endpoint.signingSecret);
      setShowSigning(true);
      toast('Signing secret rotated. Update your app to use the new one.');
      onSaved(d.endpoint, { keepOpen: true });
    } catch (err) { toast(err.message, 'error'); }
  }

  function generateSecret() {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    setForm((f) => ({ ...f, secretKey: Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('') }));
    setShowSecret(true);
  }

  return (
    <Modal
      title={editing ? 'Edit endpoint' : 'New endpoint'}
      onClose={onClose}
      footer={(
        <>
          <button className="btn" type="button" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" type="submit" form="endpoint-form" disabled={busy}>
            {busy ? <RefreshCw className="spin" aria-hidden /> : null}{editing ? 'Save changes' : 'Create endpoint'}
          </button>
        </>
      )}
    >
      <form id="endpoint-form" onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {formError && <div className="banner banner-warn" role="alert"><AlertCircle aria-hidden />{formError}</div>}

        <div className="field">
          <label htmlFor="ep-name">Name</label>
          <input id="ep-name" className="input" value={form.name} onChange={set('name')} placeholder="e.g. Razorpay payments (staging)" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'ep-name-err' : undefined} data-autofocus maxLength={80} />
          {errors.name && <span id="ep-name-err" className="error-text">{errors.name}</span>}
        </div>

        <div className="field">
          <label htmlFor="ep-provider">Webhook source</label>
          <select id="ep-provider" className="select" value={form.provider} onChange={set('provider')}>
            {PROVIDERS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <span className="hint">Decides how incoming signatures and duplicate deliveries are detected.</span>
        </div>

        <div className="field">
          <label htmlFor="ep-target">Target URL <span className="subtle">(optional)</span></label>
          <input id="ep-target" className="input mono" value={form.targetUrl} onChange={set('targetUrl')} placeholder="https://your-app.com/webhooks" inputMode="url" aria-invalid={Boolean(errors.targetUrl)} aria-describedby="ep-target-help" />
          {errors.targetUrl
            ? <span id="ep-target-help" className="error-text">{errors.targetUrl}</span>
            : <span id="ep-target-help" className="hint">Where webhooks are forwarded. Leave empty for inspect-only mode (just capture and view).</span>}
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            <span className="hint"><FlaskConical aria-hidden style={{ width: 13, height: 13, verticalAlign: -2 }} /> Built-in test target:</span>
            {['success', 'random', 'fail'].map((m) => (
              <button key={m} type="button" className="chip" onClick={() => setForm((f) => ({ ...f, targetUrl: testTargetUrl(m) }))}>
                {m === 'success' ? 'Always 200' : m === 'fail' ? 'Always 500' : 'Random 200/500'}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="ep-secret">Signing secret from the provider <span className="subtle">(optional)</span></label>
          <div className="input-group">
            <input id="ep-secret" className="input mono" type={showSecret ? 'text' : 'password'} value={form.secretKey} onChange={set('secretKey')} placeholder="Paste the webhook secret" autoComplete="off" aria-describedby="ep-secret-help" />
            <button type="button" className="btn btn-icon" onClick={() => setShowSecret((v) => !v)} aria-label={showSecret ? 'Hide secret' : 'Show secret'}>{showSecret ? <EyeOff /> : <Eye />}</button>
            <button type="button" className="btn" onClick={generateSecret} title="Generate a random secret">Generate</button>
          </div>
          <span id="ep-secret-help" className="hint">{SECRET_HELP[form.provider]}</span>
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="ep-retries">Max automatic retries</label>
            <input id="ep-retries" className="input" type="number" min={0} max={10} value={form.maxRetries} onChange={set('maxRetries')} />
            <span className="hint">Backoff: 10s → 1m → 5m → 30m → 2h, then dead letter.</span>
          </div>
          <div className="field">
            <label htmlFor="ep-timeout">Request timeout (ms)</label>
            <input id="ep-timeout" className="input" type="number" min={1000} max={30000} step={1000} value={form.timeoutMs} onChange={set('timeoutMs')} />
          </div>
        </div>

        {editing && (
          <div className="field">
            <span className="label"><KeyRound aria-hidden style={{ width: 13, height: 13, verticalAlign: -2 }} /> HookRelay signing secret</span>
            <div className="copy-field">
              <code>{showSigning ? signingSecret : 'whsec_••••••••••••••••••••••••'}</code>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setShowSigning((v) => !v)} aria-label={showSigning ? 'Hide signing secret' : 'Show signing secret'}>{showSigning ? <EyeOff /> : <Eye />}</button>
              <CopyButton text={signingSecret} label="Copy signing secret" />
              <button type="button" className="btn btn-sm" onClick={rotate}><RefreshCw aria-hidden />Rotate</button>
            </div>
            <span className="hint">Forwarded requests carry webhook-id, webhook-timestamp and webhook-signature headers (Standard Webhooks). Verify them in your app with this secret.</span>
          </div>
        )}
      </form>
    </Modal>
  );
}
