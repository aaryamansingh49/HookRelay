import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { ArrowLeft, MoreHorizontal, Pause, Pencil, Play, RotateCcw, Send, Trash2, Eraser, AlertCircle, Info } from 'lucide-react';
import { api } from '../lib/api.js';
import { useEndpoints } from '../lib/endpoints.jsx';
import { useToast } from '../lib/toast.jsx';
import { formatMs, formatNum, providerLabel } from '../lib/format.js';
import { CopyField } from '../components/Copy.jsx';
import { Menu } from '../components/Menu.jsx';
import { ConfirmDialog } from '../components/Modal.jsx';
import { EndpointFormModal } from '../components/EndpointFormModal.jsx';
import { TestFireModal } from '../components/TestFireModal.jsx';
import { EventList } from './endpoint/EventList.jsx';
import { EventInspector } from './endpoint/EventInspector.jsx';

export default function EndpointPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('event');
  const navigate = useNavigate();
  const toast = useToast();
  const { refresh: refreshList } = useEndpoints();
  const [endpoint, setEndpoint] = useState(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // 'edit' | 'fire' | 'delete' | 'clear'
  const [busy, setBusy] = useState(false);
  const [listKey, setListKey] = useState(0);
  const statsTimer = useRef();

  const load = useCallback(async () => {
    try { const d = await api(`/api/endpoints/${id}`); setEndpoint(d.endpoint); setError(''); document.title = `${d.endpoint.name} · HookRelay`; }
    catch (e) { setError(e.status === 404 ? 'This endpoint does not exist or was deleted.' : e.message); }
  }, [id]);
  useEffect(() => { setEndpoint(null); load(); }, [load]);

  const onLive = useCallback((msg) => {
    if (msg.event?.endpointId !== id) return;
    clearTimeout(statsTimer.current);
    statsTimer.current = setTimeout(load, 1500);
  }, [id, load]);

  const select = (eventId) => setParams(eventId ? { event: eventId } : {}, { replace: false });

  async function toggleActive() {
    setBusy(true);
    try {
      const d = await api(`/api/endpoints/${id}`, { method: 'PATCH', body: { isActive: !endpoint.isActive } });
      setEndpoint((e) => ({ ...e, ...d.endpoint }));
      toast(d.endpoint.isActive ? `Resumed${d.requeued ? ` — ${d.requeued} held event${d.requeued > 1 ? 's' : ''} re-queued` : ''}` : 'Paused — new webhooks are captured and held until you resume');
      refreshList();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  }
  async function replayDead() {
    try { const d = await api(`/api/endpoints/${id}/replay-dead`, { method: 'POST' }); toast(d.requeued ? `${d.requeued} dead-letter event${d.requeued > 1 ? 's' : ''} queued for replay` : 'No dead-letter events to replay'); }
    catch (e) { toast(e.message, 'error'); }
  }
  async function doDelete() {
    setBusy(true);
    try { await api(`/api/endpoints/${id}`, { method: 'DELETE' }); toast('Endpoint deleted'); refreshList(); navigate('/'); }
    catch (e) { toast(e.message, 'error'); setBusy(false); }
  }
  async function doClear() {
    setBusy(true);
    try { const d = await api(`/api/endpoints/${id}/events`, { method: 'DELETE' }); toast(`Deleted ${d.deleted} events`); setDialog(null); select(null); setListKey((k) => k + 1); load(); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  }

  if (error) {
    return (
      <main className="page">
        <div className="empty"><span className="empty-icon"><AlertCircle aria-hidden /></span><h3>Can’t open this endpoint</h3><p>{error}</p><Link className="btn" to="/">Back to overview</Link></div>
      </main>
    );
  }
  if (!endpoint) {
    return <main className="page"><div className="skeleton" style={{ height: 60 }} /><div className="skeleton" style={{ height: 480 }} /></main>;
  }

  const s = endpoint.stats || {};
  return (
    <main className="page">
      <div className="page-header">
        <div className="titles">
          <Link to="/" className="muted row" style={{ textDecoration: 'none', fontSize: 12.5, width: 'fit-content' }}><ArrowLeft aria-hidden style={{ width: 14, height: 14 }} />Overview</Link>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <h1 className="truncate">{endpoint.name}</h1>
            {endpoint.isActive ? <span className="badge badge-success">Active</span> : <span className="badge badge-held"><Pause aria-hidden />Paused</span>}
            <span className="badge badge-neutral">{providerLabel(endpoint.provider)}</span>
          </div>
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={() => setDialog('fire')}><Send aria-hidden />Send test</button>
          <button className="btn" onClick={toggleActive} disabled={busy}>{endpoint.isActive ? <><Pause aria-hidden />Pause</> : <><Play aria-hidden />Resume</>}</button>
          <button className="btn" onClick={() => setDialog('edit')}><Pencil aria-hidden />Edit</button>
          <Menu label="More actions" icon={<MoreHorizontal />}>
            <button role="menuitem" onClick={replayDead}><RotateCcw aria-hidden />Replay all dead letters</button>
            <button role="menuitem" onClick={() => setDialog('clear')}><Eraser aria-hidden />Clear all events</button>
            <hr />
            <button role="menuitem" className="danger" onClick={() => setDialog('delete')}><Trash2 aria-hidden />Delete endpoint</button>
          </Menu>
        </div>
      </div>

      <div className="card" style={{ padding: 16, display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) repeat(4, minmax(0, 1fr))', gap: 16, alignItems: 'center' }} id="ep-summary">
        <div style={{ minWidth: 0 }}>
          <div className="label" style={{ marginBottom: 6 }}>Ingest URL — give this to the webhook sender</div>
          <CopyField value={endpoint.ingestUrl} label="Copy ingest URL" />
          <div className="hint truncate" style={{ marginTop: 6 }} title={endpoint.targetUrl || ''}>
            Forwards to <span className="mono">{endpoint.targetUrl || 'nowhere (inspect-only mode)'}</span>
          </div>
        </div>
        <Stat label="Total events" value={formatNum(s.total)} />
        <Stat label="Success rate" value={s.successRate == null ? '—' : `${s.successRate}%`} />
        <Stat label="Avg / p95 latency" value={`${formatMs(s.avgLatencyMs)}`} sub={`p95 ${formatMs(s.p95LatencyMs)}`} />
        <Stat label="Dead letter" value={formatNum(s.dead)} danger={s.dead > 0} />
      </div>
      <style>{`@media (max-width: 1000px){ #ep-summary{ grid-template-columns: repeat(2, minmax(0,1fr)) !important } #ep-summary > :first-child{ grid-column: 1 / -1 } }`}</style>

      {!endpoint.isActive && (
        <div className="banner banner-info"><Info aria-hidden /><span>This endpoint is paused. Incoming webhooks are still captured (and acknowledged with 200) but held. Resume to deliver them in order.</span></div>
      )}

      <div className={`inspector-layout ${selectedId ? 'has-selection' : ''}`}>
        <EventList key={`${id}-${listKey}`} endpoint={endpoint} selectedId={selectedId} onSelect={select} onLive={onLive} />
        <EventInspector key={selectedId || 'none'} eventId={selectedId} endpoint={endpoint} onBack={() => select(null)} />
      </div>

      {dialog === 'edit' && (
        <EndpointFormModal endpoint={endpoint} onClose={() => setDialog(null)} onSaved={(ep, opts) => { setEndpoint((e) => ({ ...e, ...ep })); refreshList(); if (!opts?.keepOpen) setDialog(null); }} />
      )}
      {dialog === 'fire' && <TestFireModal endpoint={endpoint} onClose={() => setDialog(null)} onFired={(ev) => { setDialog(null); select(ev.id); }} />}
      {dialog === 'delete' && (
        <ConfirmDialog title="Delete endpoint?" danger busy={busy} confirmLabel="Delete endpoint" onConfirm={doDelete} onClose={() => setDialog(null)}
          message={`“${endpoint.name}” and all ${formatNum(s.total)} of its events will be permanently deleted. Webhooks sent to its ingest URL will get 404.`} />
      )}
      {dialog === 'clear' && (
        <ConfirmDialog title="Clear all events?" danger busy={busy} confirmLabel="Clear events" onConfirm={doClear} onClose={() => setDialog(null)}
          message={`All ${formatNum(s.total)} captured events and their delivery history will be deleted. The endpoint and its URL stay the same.`} />
      )}
    </main>
  );
}

function Stat({ label, value, sub, danger }) {
  return (
    <div>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value" style={{ fontSize: 20, ...(danger ? { color: 'var(--st-dead)' } : {}) }}>{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}
