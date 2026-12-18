import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Inbox, RefreshCw, AlertCircle } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLiveEvents, useLiveStatus } from '../../lib/live.jsx';
import { timeAgo } from '../../lib/format.js';
import { STATUS, SignatureBadge, CodePill } from '../../components/Badges.jsx';
import { CopyField } from '../../components/Copy.jsx';

const FILTERS = [
  { key: '', label: 'All' },
  { key: 'success', label: 'Delivered' },
  { key: 'failed', label: 'Retrying' },
  { key: 'dead', label: 'Dead' },
  { key: 'pending,held', label: 'Queued / held' },
  { key: 'skipped', label: 'Not forwarded' },
];

function matches(ev, f) {
  if (f.status && !f.status.split(',').includes(ev.status)) return false;
  if (f.signature === 'valid' && ev.signatureValid !== true) return false;
  if (f.signature === 'invalid' && ev.signatureValid !== false) return false;
  if (f.q) return false; // text search needs the server; new events appear after refresh
  return true;
}

export function EventList({ endpoint, selectedId, onSelect, onLive }) {
  const live = useLiveStatus();
  const [filters, setFilters] = useState({ status: '', signature: '', q: '' });
  const [qInput, setQInput] = useState('');
  const [events, setEvents] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [newIds, setNewIds] = useState(() => new Set());
  const [announce, setAnnounce] = useState('');
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const fetchPage = useCallback(async (after) => {
    const p = new URLSearchParams({ limit: '50' });
    if (filters.status) p.set('status', filters.status);
    if (filters.signature) p.set('signature', filters.signature);
    if (filters.q) p.set('q', filters.q);
    if (after) p.set('cursor', after);
    return api(`/api/endpoints/${endpoint.id}/events?${p}`);
  }, [endpoint.id, filters]);

  useEffect(() => {
    let cancelled = false;
    setEvents(null); setError('');
    fetchPage().then((d) => { if (!cancelled) { setEvents(d.events); setCursor(d.nextCursor); } })
      .catch((e) => { if (!cancelled) { setError(e.message); setEvents([]); } });
    return () => { cancelled = true; };
  }, [fetchPage]);

  // Debounced search
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === qInput.trim() ? f : { ...f, q: qInput.trim() })), 350);
    return () => clearTimeout(t);
  }, [qInput]);

  useLiveEvents((msg) => {
    const ev = msg.event;
    if (!ev || ev.endpointId !== endpoint.id) return;
    onLive(msg);
    if (msg.type === 'event.created') {
      if (!matches(ev, filtersRef.current)) return;
      setEvents((list) => (list && !list.some((e) => e.id === ev.id) ? [ev, ...list] : list));
      setNewIds((s) => new Set(s).add(ev.id));
      setAnnounce(`New webhook received${ev.eventType ? `: ${ev.eventType}` : ''}`);
    } else if (msg.type === 'event.updated') {
      setEvents((list) => list?.map((e) => (e.id === ev.id ? { ...e, ...ev } : e)));
    }
  });

  async function loadMore() {
    setLoadingMore(true);
    try { const d = await fetchPage(cursor); setEvents((l) => [...l, ...d.events]); setCursor(d.nextCursor); }
    catch (e) { setError(e.message); } finally { setLoadingMore(false); }
  }

  const hasFilters = filters.status || filters.signature || filters.q;
  const curl = `curl -X POST '${endpoint.ingestUrl}' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"event":"order.created","amount":499}'`;

  return (
    <section className="card event-list-card" aria-label="Webhook events">
      <div className="card-header" style={{ minHeight: 48 }}>
        <h2>Events</h2>
        <span className={`live-indicator ${live ? '' : 'off'}`} style={{ marginLeft: 'auto' }}><span className="pulse" aria-hidden />{live ? 'Live' : 'Offline'}</span>
      </div>
      <div className="filters">
        <div style={{ position: 'relative' }}>
          <Search aria-hidden style={{ position: 'absolute', left: 9, top: 10, width: 15, height: 15, color: 'var(--color-subtle-foreground)' }} />
          <label htmlFor="ev-search" className="sr-only">Search payloads</label>
          <input id="ev-search" className="input" style={{ paddingLeft: 30, minHeight: 34 }} placeholder="Search payload, event type or ID" value={qInput} onChange={(e) => setQInput(e.target.value)} type="search" />
        </div>
        <div className="chips" role="group" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button key={f.key || 'all'} className="chip" aria-pressed={filters.status === f.key} onClick={() => setFilters((x) => ({ ...x, status: f.key }))}>{f.label}</button>
          ))}
        </div>
        <div className="row">
          <label htmlFor="ev-sig" className="hint">Signature</label>
          <select id="ev-sig" className="select" style={{ minHeight: 30, padding: '3px 8px', fontSize: 12.5, width: 'auto' }} value={filters.signature} onChange={(e) => setFilters((x) => ({ ...x, signature: e.target.value }))}>
            <option value="">Any</option><option value="valid">Verified</option><option value="invalid">Invalid</option><option value="unchecked">Not checked</option>
          </select>
        </div>
      </div>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announce}</div>

      {error && <div className="banner banner-warn" style={{ margin: 12 }} role="alert"><AlertCircle aria-hidden />{error}</div>}

      {events === null ? (
        <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton" style={{ height: 48 }} />)}</div>
      ) : events.length === 0 ? (
        hasFilters ? (
          <div className="empty"><span className="empty-icon"><Search aria-hidden /></span><h3>No matching events</h3><p>Try a different filter or search.</p>
            <button className="btn btn-sm" onClick={() => { setQInput(''); setFilters({ status: '', signature: '', q: '' }); }}>Clear filters</button></div>
        ) : (
          <div className="empty" style={{ alignItems: 'stretch', textAlign: 'left' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8 }}>
              <span className="empty-icon"><Inbox aria-hidden /></span>
              <h3>Waiting for the first webhook…</h3>
              <p>Paste the ingest URL into your provider, use “Send test”, or run:</p>
            </div>
            <div className="code-block"><pre style={{ fontSize: 11.5 }}>{curl}</pre></div>
            <CopyField value={curl} label="Copy cURL command" />
          </div>
        )
      ) : (
        <ul className="event-list">
          {events.map((ev) => {
            const st = STATUS[ev.isDuplicate ? 'skipped' : ev.status] || STATUS.pending;
            return (
              <li key={ev.id}>
                <button className={`event-item ${newIds.has(ev.id) ? 'is-new' : ''}`} aria-current={selectedId === ev.id} onClick={() => onSelect(ev.id)}>
                  <span className="status-dot" style={{ background: st.color }} aria-hidden />
                  <span className="ev-type truncate">{ev.eventType || <span className="subtle">{ev.contentType?.split(';')[0] || 'no body'}</span>}</span>
                  <span className="row" style={{ gap: 6 }}>
                    <SignatureBadge valid={ev.signatureValid} compact />
                    {ev.lastResponseStatus != null && <CodePill code={ev.lastResponseStatus} />}
                  </span>
                  <span className="ev-meta">
                    <span className="badge-method badge">{ev.method}</span>
                    <span style={{ color: st.color }}>{ev.isDuplicate ? 'Duplicate' : st.label}</span>
                    {ev.attemptCount > 0 && <span>· {ev.attemptCount} attempt{ev.attemptCount > 1 ? 's' : ''}</span>}
                    <span style={{ marginLeft: 'auto' }} title={new Date(ev.receivedAt).toLocaleString()}>{timeAgo(ev.receivedAt)}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {cursor && (
            <li style={{ padding: 8, display: 'flex', justifyContent: 'center' }}>
              <button className="btn btn-sm" onClick={loadMore} disabled={loadingMore}>{loadingMore && <RefreshCw className="spin" aria-hidden />}Load older events</button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
