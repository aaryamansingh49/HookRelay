import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronRight, Clock, MousePointerClick, RefreshCw, RotateCcw, ShieldAlert, ShieldCheck, ShieldQuestion, Terminal, X, AlertCircle } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLiveEvents } from '../../lib/live.jsx';
import { useToast } from '../../lib/toast.jsx';
import { useCopy } from '../../lib/useCopy.js';
import { formatBytes, formatDateTime, formatMs, timeAgo, toCurl } from '../../lib/format.js';
import { StatusBadge, CodePill } from '../../components/Badges.jsx';
import { CopyButton } from '../../components/Copy.jsx';
import { JsonView, prettyMaybeJson } from '../../components/JsonView.jsx';
import { Menu } from '../../components/Menu.jsx';

export function EventInspector({ eventId, endpoint, onBack }) {
  const toast = useToast();
  const [event, setEvent] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('body');
  const [rawMode, setRawMode] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [, copyCurl] = useCopy();

  const load = useCallback(async () => {
    if (!eventId) return;
    try { const d = await api(`/api/events/${eventId}`); setEvent(d.event); setError(''); }
    catch (e) { setError(e.status === 404 ? 'This event no longer exists.' : e.message); }
  }, [eventId]);
  useEffect(() => { load(); }, [load]);
  useLiveEvents((msg) => { if (msg.type === 'event.updated' && msg.event?.id === eventId) load(); });

  async function replay() {
    setReplaying(true);
    try { await api(`/api/events/${eventId}/replay`, { method: 'POST' }); toast('Replay queued'); load(); }
    catch (e) { toast(e.message, 'error'); } finally { setReplaying(false); }
  }

  if (!eventId) {
    return (
      <section className="card inspector-card" aria-label="Event details">
        <div className="empty">
          <span className="empty-icon"><MousePointerClick aria-hidden /></span>
          <h3>Select an event</h3>
          <p>See the exact payload and headers that were received, whether the signature checked out, and every delivery attempt.</p>
        </div>
      </section>
    );
  }
  if (error) {
    return <section className="card inspector-card"><div className="empty"><span className="empty-icon"><AlertCircle aria-hidden /></span><h3>Couldn’t load event</h3><p>{error}</p><button className="btn btn-sm" onClick={onBack}>Back to list</button></div></section>;
  }
  if (!event) {
    return <section className="card inspector-card" aria-busy="true"><div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{[40, 90, 300].map((h, i) => <div key={i} className="skeleton" style={{ height: h }} />)}</div></section>;
  }

  const headerCount = Object.keys(event.headers || {}).length;
  const queryCount = Object.keys(event.query || {}).length;
  const body = event.payload ?? prettyMaybeJson(event.rawBody).value;
  const localUrl = 'http://localhost:3000/webhooks';

  return (
    <section className="card inspector-card" aria-label="Event details">
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <button className="btn btn-ghost btn-icon btn-sm mobile-only" onClick={onBack} aria-label="Back to event list"><ArrowLeft /></button>
        <h2 className="mono truncate" style={{ fontSize: 13.5 }}>{event.eventType || 'Webhook'}</h2>
        <StatusBadge status={event.status} isDuplicate={event.isDuplicate} />
        <span className="spacer" />
        <Menu label="Copy as cURL" buttonClass="btn btn-sm" icon={<><Terminal aria-hidden />cURL</>}>
          <button role="menuitem" onClick={() => { copyCurl(toCurl(event, endpoint.targetUrl || endpoint.ingestUrl)); toast('cURL copied'); }}>Copy for target URL</button>
          <button role="menuitem" onClick={() => { copyCurl(toCurl(event, localUrl)); toast(`cURL copied (edit ${localUrl})`); }}>Copy for localhost</button>
          <button role="menuitem" onClick={() => { copyCurl(toCurl(event, endpoint.ingestUrl)); toast('cURL copied'); }}>Copy for ingest URL</button>
        </Menu>
        <button className="btn btn-primary btn-sm" onClick={replay} disabled={replaying || !endpoint.targetUrl} title={endpoint.targetUrl ? 'Deliver this event again now' : 'Add a target URL to replay'}>
          {replaying ? <RefreshCw className="spin" aria-hidden /> : <RotateCcw aria-hidden />}Replay
        </button>
      </div>

      <dl className="meta-grid">
        <div><dt>Event ID</dt><dd className="row mono" style={{ gap: 2 }}><span className="truncate" style={{ fontSize: 12 }}>{event.id}</span><CopyButton text={event.id} label="Copy event ID" /></dd></div>
        <div><dt>Received</dt><dd title={event.receivedAt}>{formatDateTime(event.receivedAt)}</dd></div>
        <div><dt>Request</dt><dd className="mono" style={{ fontSize: 12 }}>{event.method} · {formatBytes(event.sizeBytes)}</dd></div>
        <div><dt>Content type</dt><dd className="mono truncate" style={{ fontSize: 12 }}>{event.contentType || '—'}</dd></div>
        <div><dt>Source IP</dt><dd className="mono" style={{ fontSize: 12 }}>{event.sourceIp || '—'}</dd></div>
        <div><dt>Idempotency key</dt><dd className="mono truncate" style={{ fontSize: 12 }} title={event.idempotencyKey || ''}>{event.idempotencyKey || '—'}</dd></div>
      </dl>

      <SignatureBox valid={event.signatureValid} reason={event.signatureReason} />

      <div className="tabs" role="tablist" aria-label="Event sections" style={{ marginTop: 12 }}>
        {[['body', 'Body'], ['headers', 'Headers', headerCount], ['attempts', 'Delivery attempts', event.attempts.length], ...(queryCount ? [['query', 'Query', queryCount]] : [])].map(([k, label, count]) => (
          <button key={k} role="tab" id={`tab-${k}`} aria-controls={`panel-${k}`} aria-selected={tab === k} className="tab" onClick={() => setTab(k)}>
            {label}{count != null && <span className="count">{count}</span>}
          </button>
        ))}
      </div>

      <div className="card-body" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} style={{ flex: 1 }}>
        {tab === 'body' && (
          <div className="code-block">
            <div className="code-actions">
              {body != null && <div className="segmented" role="group" aria-label="Body view"><button aria-pressed={!rawMode} onClick={() => setRawMode(false)}>Pretty</button><button aria-pressed={rawMode} onClick={() => setRawMode(true)}>Raw</button></div>}
              <CopyButton text={rawMode || body == null ? event.rawBody : JSON.stringify(body, null, 2)} label="Copy body" />
            </div>
            {rawMode || body == null ? <JsonView raw={event.rawBody} /> : <JsonView value={body} />}
          </div>
        )}
        {tab === 'headers' && <KvTable obj={event.headers} />}
        {tab === 'query' && <KvTable obj={event.query} />}
        {tab === 'attempts' && <Attempts event={event} endpoint={endpoint} />}
      </div>
    </section>
  );
}

function SignatureBox({ valid, reason }) {
  const cfg = valid === true
    ? { cls: 'sig-valid', Icon: ShieldCheck, title: 'Signature verified' }
    : valid === false
      ? { cls: 'sig-invalid', Icon: ShieldAlert, title: 'Signature invalid' }
      : { cls: 'sig-unchecked', Icon: ShieldQuestion, title: 'Signature not checked' };
  return (
    <div className={`sig-box ${cfg.cls}`}>
      <cfg.Icon aria-hidden />
      <div><strong style={{ fontWeight: 600 }}>{cfg.title}</strong><div className="muted" style={{ fontSize: 12.5 }}>{reason}{valid == null && ' Add the provider’s secret in Edit to verify.'}</div></div>
    </div>
  );
}

function KvTable({ obj }) {
  const entries = Object.entries(obj || {});
  if (!entries.length) return <p className="muted">None</p>;
  return (
    <div className="table-wrap" style={{ border: '1px solid var(--color-border)', borderRadius: 8 }}>
      <table className="kv-table"><tbody>
        {entries.map(([k, v]) => (
          <tr key={k}><td>{k}</td><td>{typeof v === 'string' ? v : JSON.stringify(v)}</td></tr>
        ))}
      </tbody></table>
    </div>
  );
}

function Attempts({ event, endpoint }) {
  const [open, setOpen] = useState(() => new Set(event.attempts[0] ? [event.attempts[0].id] : []));
  const toggle = (id) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  if (!event.attempts.length) {
    const msg = event.status === 'skipped'
      ? (event.isDuplicate ? 'Duplicate of an earlier delivery (same idempotency key), so it was not forwarded again.' : 'No target URL — this endpoint is in inspect-only mode.')
      : event.status === 'held' ? 'Endpoint is paused. This event will be delivered when you resume it.' : 'Queued — the first attempt is about to run.';
    return <p className="muted">{msg}</p>;
  }

  return (
    <ol className="timeline" aria-label="Delivery attempts, newest first">
      {event.status === 'failed' && event.nextRetryAt && (
        <li>
          <span className="tl-icon tl-next"><Clock aria-hidden /></span>
          <div style={{ fontSize: 13, paddingTop: 1 }}>
            <strong style={{ fontWeight: 600 }}>Next automatic retry {timeAgo(event.nextRetryAt)}</strong>
            <span className="muted"> · attempt {event.attemptCount + 1} of {endpoint.maxRetries + 1}</span>
          </div>
        </li>
      )}
      {event.attempts.map((a) => {
        const ok = !a.errorMessage;
        const isOpen = open.has(a.id);
        const resp = prettyMaybeJson(a.responseBody);
        return (
          <li key={a.id}>
            <span className={`tl-icon ${ok ? 'tl-ok' : 'tl-fail'}`}>{ok ? <Check aria-hidden /> : <X aria-hidden />}</span>
            <div className="tl-card">
              <button className="tl-head" onClick={() => toggle(a.id)} aria-expanded={isOpen}>
                {isOpen ? <ChevronDown aria-hidden style={{ width: 14, height: 14 }} /> : <ChevronRight aria-hidden style={{ width: 14, height: 14 }} />}
                <strong style={{ fontWeight: 600 }}>Attempt {a.attemptNumber}</strong>
                {a.trigger === 'manual' && <span className="badge badge-neutral" style={{ height: 20 }}>Manual replay</span>}
                <CodePill code={a.responseStatus} />
                <span className="muted mono" style={{ fontSize: 12 }}>{formatMs(a.latencyMs)}</span>
                <span className="muted" style={{ marginLeft: 'auto', fontSize: 12 }} title={a.attemptedAt}>{formatDateTime(a.attemptedAt)}</span>
              </button>
              {isOpen && (
                <div className="tl-detail">
                  <div className="hint mono truncate" title={a.targetUrl}>{event.method} → {a.targetUrl}</div>
                  {a.errorMessage && <div className="error-text"><AlertCircle aria-hidden style={{ width: 13, height: 13 }} />{a.errorMessage}</div>}
                  {a.responseBody != null && (
                    <>
                      <span className="label">Response body</span>
                      <div className="code-block"><div className="code-actions"><CopyButton text={a.responseBody} label="Copy response" /></div>
                        {resp.value != null ? <JsonView value={resp.value} /> : <JsonView raw={a.responseBody} />}
                      </div>
                    </>
                  )}
                  {a.responseHeaders && <details><summary className="label" style={{ cursor: 'pointer' }}>Response headers</summary><div style={{ marginTop: 8 }}><KvTable obj={a.responseHeaders} /></div></details>}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
