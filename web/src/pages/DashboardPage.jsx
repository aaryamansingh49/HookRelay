import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, CheckCircle2, Gauge, Inbox, Plus, RotateCw, XOctagon, Webhook, AlertCircle } from 'lucide-react';
import { api } from '../lib/api.js';
import { useEndpoints } from '../lib/endpoints.jsx';
import { useLiveEvents } from '../lib/live.jsx';
import { formatMs, formatNum, providerLabel, timeAgo } from '../lib/format.js';
import { DeliveryChart } from '../components/DeliveryChart.jsx';
import { CopyButton } from '../components/Copy.jsx';

function Kpi({ icon: Icon, label, value, sub, tone }) {
  return (
    <div className="card kpi">
      <span className="kpi-label"><Icon aria-hidden style={tone ? { color: tone } : undefined} />{label}</span>
      <span className="kpi-value">{value}</span>
      {sub && <span className="kpi-sub">{sub}</span>}
    </div>
  );
}

export default function DashboardPage() {
  const { endpoints, openCreate, error: epError } = useEndpoints();
  const navigate = useNavigate();
  const [range, setRange] = useState('24h');
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const timer = useRef();

  const load = useCallback(async () => {
    try { setStats(await api(`/api/analytics/overview?range=${range}`)); setError(''); } catch (e) { setError(e.message); }
  }, [range]);
  useEffect(() => { load(); }, [load]);
  useLiveEvents(() => { clearTimeout(timer.current); timer.current = setTimeout(load, 1500); });

  useEffect(() => { document.title = 'Overview · HookRelay'; }, []);

  const s = stats;
  const loading = !s && !error;

  return (
    <main className="page">
      <div className="page-header">
        <div className="titles">
          <h1>Overview</h1>
          <p className="muted">Every webhook across your endpoints, updated live.</p>
        </div>
        <div className="segmented" role="group" aria-label="Time range">
          {['24h', '7d'].map((r) => <button key={r} aria-pressed={range === r} onClick={() => setRange(r)}>{r === '24h' ? 'Last 24 hours' : 'Last 7 days'}</button>)}
        </div>
        <button className="btn btn-primary" onClick={openCreate}><Plus aria-hidden />New endpoint</button>
      </div>

      {(error || epError) && <div className="banner banner-warn" role="alert"><AlertCircle aria-hidden />{error || epError}</div>}

      <section className="kpis" aria-label="Key metrics">
        {loading ? [0, 1, 2, 3, 4].map((i) => <div key={i} className="card kpi"><div className="skeleton" style={{ height: 14, width: '60%' }} /><div className="skeleton" style={{ height: 28, width: '40%' }} /></div>) : s && (
          <>
            <Kpi icon={Inbox} label="Received" value={formatNum(s.received)} sub={`${formatNum(s.attempts)} delivery attempts`} />
            <Kpi icon={CheckCircle2} tone="var(--st-success)" label="Success rate" value={s.successRate == null ? '—' : `${s.successRate}%`} sub={`${formatNum(s.success)} delivered`} />
            <Kpi icon={Gauge} label="Avg latency" value={formatMs(s.avgLatencyMs)} sub={`p95 ${formatMs(s.p95LatencyMs)}`} />
            <Kpi icon={RotateCw} tone="var(--st-failed)" label="Retrying" value={formatNum(s.retrying)} sub={`${formatNum(s.pending)} queued or on hold`} />
            <Kpi icon={XOctagon} tone="var(--st-dead)" label="Dead letter" value={formatNum(s.dead)} sub={`${formatNum(s.invalidSignatures)} invalid signatures`} />
          </>
        )}
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
        <section className="card" aria-labelledby="chart-title">
          <div className="card-header"><Activity aria-hidden style={{ width: 16, height: 16, color: 'var(--color-muted-foreground)' }} /><h2 id="chart-title">Deliveries</h2>
            {s?.statusCodes?.length > 0 && (
              <span className="muted row" style={{ marginLeft: 'auto', fontSize: 12, flexWrap: 'wrap' }}>
                Responses:
                {s.statusCodes.map((c) => <span key={c.code} className="code-pill">{c.code} × {c.count}</span>)}
              </span>
            )}
          </div>
          <div className="card-body">
            {s ? <DeliveryChart series={s.series} range={range} /> : <div className="skeleton" style={{ height: 200 }} />}
          </div>
        </section>
      </div>

      <section className="card" aria-labelledby="ep-title">
        <div className="card-header"><Webhook aria-hidden style={{ width: 16, height: 16, color: 'var(--color-muted-foreground)' }} /><h2 id="ep-title">Endpoints</h2></div>
        {endpoints === null ? (
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 36 }} />)}</div>
        ) : endpoints.length === 0 ? (
          <div className="empty">
            <span className="empty-icon"><Webhook aria-hidden /></span>
            <h3>Create your first endpoint</h3>
            <p>You get a unique ingest URL. Paste it into Razorpay, Stripe, GitHub or Zoho Flow and every webhook shows up here instantly.</p>
            <button className="btn btn-primary" onClick={openCreate}><Plus aria-hidden />New endpoint</button>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th><th className="hide-sm">Source</th><th className="hide-sm">Forwards to</th><th>State</th>
                  <th className="num">24h</th><th className="num hide-sm">Delivered</th><th className="num hide-sm">Dead</th><th className="hide-sm">Last event</th><th><span className="sr-only">Ingest URL</span></th>
                </tr>
              </thead>
              <tbody>
                {endpoints.map((ep) => (
                  <tr key={ep.id} className="clickable" onClick={() => navigate(`/endpoints/${ep.id}`)}>
                    <td><a href={`/endpoints/${ep.id}`} onClick={(e) => { e.preventDefault(); navigate(`/endpoints/${ep.id}`); }} style={{ fontWeight: 500, textDecoration: 'none' }}>{ep.name}</a></td>
                    <td className="muted nowrap hide-sm">{providerLabel(ep.provider)}</td>
                    <td className="mono truncate hide-sm" style={{ maxWidth: 260 }} title={ep.targetUrl || ''}>{ep.targetUrl || <span className="subtle">Inspect only</span>}</td>
                    <td>{ep.isActive ? <span className="badge badge-success">Active</span> : <span className="badge badge-held">Paused</span>}</td>
                    <td className="num">{formatNum(ep.stats?.last24h)}</td>
                    <td className="num hide-sm">{formatNum(ep.stats?.success)}</td>
                    <td className="num hide-sm" style={ep.stats?.dead ? { color: 'var(--st-dead)' } : undefined}>{formatNum(ep.stats?.dead)}</td>
                    <td className="muted nowrap hide-sm">{timeAgo(ep.stats?.lastEventAt)}</td>
                    <td onClick={(e) => e.stopPropagation()}><CopyButton text={ep.ingestUrl} label={`Copy ingest URL for ${ep.name}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
