import { useMemo, useState } from 'react';
import { Send, RefreshCw } from 'lucide-react';
import { Modal } from './Modal.jsx';
import { api } from '../lib/api.js';
import { useToast } from '../lib/toast.jsx';
import { providerLabel } from '../lib/format.js';

const now = () => Math.floor(Date.now() / 1000);
const rid = () => Math.random().toString(36).slice(2, 12);

const TEMPLATES = {
  razorpay: () => ({
    entity: 'event', account_id: 'acc_TEST123', event: 'payment.captured', contains: ['payment'], created_at: now(),
    payload: { payment: { entity: { id: `pay_${rid()}`, amount: 49900, currency: 'INR', status: 'captured', method: 'upi', email: 'customer@example.com' } } },
  }),
  stripe: () => ({
    id: `evt_${rid()}`, object: 'event', type: 'payment_intent.succeeded', created: now(), livemode: false,
    data: { object: { id: `pi_${rid()}`, object: 'payment_intent', amount: 2000, currency: 'usd', status: 'succeeded' } },
  }),
  github: () => ({
    ref: 'refs/heads/main', before: '0000000', after: rid(),
    repository: { id: 1, full_name: 'octo-org/demo-repo', private: false },
    pusher: { name: 'octocat' }, commits: [{ id: rid(), message: 'Fix webhook handler', author: { name: 'octocat' } }],
  }),
  shopify: () => ({ id: Number(String(now()) + '1'), email: 'buyer@example.com', total_price: '59.00', currency: 'USD', financial_status: 'paid' }),
  generic: () => ({ event: 'order.created', id: `ord_${rid()}`, amount: 1299, currency: 'INR', created_at: new Date().toISOString() }),
};

const EXTRA_HEADERS = {
  github: () => ({ 'x-github-event': 'push', 'x-github-delivery': crypto.randomUUID() }),
  razorpay: () => ({ 'x-razorpay-event-id': `evt_${rid()}` }),
  shopify: () => ({ 'x-shopify-topic': 'orders/paid', 'x-shopify-webhook-id': crypto.randomUUID() }),
};

export function TestFireModal({ endpoint, onClose, onFired }) {
  const toast = useToast();
  const [template, setTemplate] = useState(endpoint.provider);
  const [text, setText] = useState(() => JSON.stringify(TEMPLATES[endpoint.provider](), null, 2));
  const [sign, setSign] = useState(Boolean(endpoint.secretKey));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const parseError = useMemo(() => { try { JSON.parse(text); return ''; } catch (e) { return e.message; } }, [text]);

  const pick = (t) => { setTemplate(t); setText(JSON.stringify(TEMPLATES[t](), null, 2)); };

  async function fire() {
    if (parseError) return;
    setBusy(true); setErr('');
    try {
      const d = await api(`/api/endpoints/${endpoint.id}/test-fire`, {
        method: 'POST',
        body: { payload: JSON.parse(text), sign, headers: EXTRA_HEADERS[template]?.() ?? {} },
      });
      toast('Test webhook sent');
      onFired(d.event);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <Modal
      title="Send a test webhook"
      size="lg"
      onClose={onClose}
      footer={(
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={fire} disabled={busy || Boolean(parseError)}>
            {busy ? <RefreshCw className="spin" aria-hidden /> : <Send aria-hidden />}Send webhook
          </button>
        </>
      )}
    >
      <p className="muted">The payload goes through the same pipeline as a real webhook: stored, signature-checked, queued and forwarded.</p>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <span className="label">Template</span>
        <div className="chips" role="group" aria-label="Payload template">
          {Object.keys(TEMPLATES).map((t) => (
            <button key={t} type="button" className="chip" aria-pressed={template === t} onClick={() => pick(t)}>{t === 'generic' ? 'Generic' : providerLabel(t)}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="tf-body">JSON payload</label>
        <textarea id="tf-body" className="textarea" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-invalid={Boolean(parseError)} aria-describedby="tf-err" rows={14} />
        <span id="tf-err" className={parseError ? 'error-text' : 'hint'}>{parseError ? `Invalid JSON: ${parseError}` : 'Valid JSON'}</span>
      </div>
      <label className="switch">
        <input type="checkbox" checked={sign} onChange={(e) => setSign(e.target.checked)} disabled={!endpoint.secretKey} />
        Sign it like {endpoint.provider === 'generic' ? 'a generic HMAC sender' : providerLabel(endpoint.provider)} would
        {!endpoint.secretKey && <span className="subtle">(add a secret to the endpoint first)</span>}
      </label>
      {err && <div className="error-text" role="alert">{err}</div>}
    </Modal>
  );
}
