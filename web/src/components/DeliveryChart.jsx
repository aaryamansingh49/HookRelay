import { useEffect, useMemo, useRef, useState } from 'react';

const SERIES = [
  { key: 'success', label: 'Delivered', color: 'var(--chart-success)' },
  { key: 'failed', label: 'Failed / dead', color: 'var(--chart-failed)' },
  { key: 'other', label: 'In progress / not forwarded', color: 'var(--chart-other)' },
];

/**
 * Stacked bars (one per hour/day). Plain SVG: 2px surface gap between segments,
 * 4px rounded top on the stack, recessive grid, hover tooltip, table view for screen readers.
 */
export function DeliveryChart({ series, range }) {
  const [hover, setHover] = useState(null);
  const [showTable, setShowTable] = useState(false);
  // Render at the real pixel width so text and marks keep their size (no viewBox scaling)
  const wrapRef = useRef(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => setW(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [showTable]);
  const H = 200; const PAD = { l: 36, r: 8, t: 8, b: 24 };
  const innerW = W - PAD.l - PAD.r; const innerH = H - PAD.t - PAD.b;

  const { max, ticks } = useMemo(() => {
    const m = Math.max(1, ...series.map((d) => d.success + d.failed + d.other));
    const step = niceStep(m / 3);
    const top = Math.ceil(m / step) * step;
    return { max: top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
  }, [series]);

  const fmtLabel = (t) => {
    const d = new Date(t);
    return range === '7d' ? d.toLocaleDateString(undefined, { weekday: 'short' }) : d.toLocaleTimeString(undefined, { hour: '2-digit' });
  };
  const fmtFull = (t) => {
    const d = new Date(t);
    return range === '7d' ? d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const n = series.length || 1;
  const slot = innerW / n;
  const barW = Math.max(4, Math.min(28, slot * 0.62));
  const y = (v) => PAD.t + innerH - (v / max) * innerH;
  const total = series.reduce((a, d) => a + d.success + d.failed + d.other, 0);
  const labelEvery = Math.ceil(n / Math.max(2, Math.floor(innerW / 70)));

  return (
    <div>
      <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
        <div className="chart-legend" aria-hidden>
          {SERIES.map((s) => <span key={s.key} className="legend-item"><span className="legend-swatch" style={{ background: s.color }} />{s.label}</span>)}
        </div>
        <span className="spacer" />
        <button className="btn btn-ghost btn-sm" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable}>{showTable ? 'Show chart' : 'View as table'}</button>
      </div>

      {showTable ? (
        <div className="table-wrap" style={{ maxHeight: 240, overflowY: 'auto' }}>
          <table className="table">
            <thead><tr><th>{range === '7d' ? 'Day' : 'Hour'}</th>{SERIES.map((s) => <th key={s.key} className="num">{s.label}</th>)}</tr></thead>
            <tbody>{series.map((d) => <tr key={d.t}><td>{fmtFull(d.t)}</td>{SERIES.map((s) => <td key={s.key} className="num">{d[s.key]}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div ref={wrapRef} style={{ position: 'relative' }}>
          <svg width={W} height={H} style={{ display: 'block' }} role="img" aria-label={`Webhook deliveries over the last ${range === '7d' ? '7 days' : '24 hours'}: ${total} events. Use "View as table" for values.`} onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--color-border-strong)' : 'var(--chart-grid)'} strokeWidth="1" />
                <text x={PAD.l - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="10.5" fill="var(--color-muted-foreground)" fontFamily="var(--font-mono)">{t}</text>
              </g>
            ))}
            {series.map((d, i) => {
              const cx = PAD.l + slot * i + slot / 2;
              const x = cx - barW / 2;
              let acc = 0;
              const segs = SERIES.map((s) => ({ ...s, v: d[s.key] })).filter((s) => s.v > 0);
              return (
                <g key={d.t}>
                  {/* oversized hit target */}
                  <rect x={PAD.l + slot * i} y={PAD.t} width={slot} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} />
                  {hover === i && <rect x={PAD.l + slot * i} y={PAD.t} width={slot} height={innerH} fill="rgba(148,163,184,0.06)" pointerEvents="none" />}
                  {segs.map((s, j) => {
                    const y0 = y(acc); const y1 = y(acc + s.v); acc += s.v;
                    const isTop = j === segs.length - 1;
                    const h = Math.max(1, y0 - y1 - (isTop ? 0 : 2)); // 2px surface gap between segments
                    return isTop
                      ? <path key={s.key} d={roundedTop(x, y1, barW, h, Math.min(4, barW / 2, h))} fill={s.color} pointerEvents="none" />
                      : <rect key={s.key} x={x} y={y1 + 2} width={barW} height={h} fill={s.color} pointerEvents="none" />;
                  })}
                  {i % labelEvery === 0 && <text x={cx} y={H - 6} textAnchor="middle" fontSize="10.5" fill="var(--color-muted-foreground)">{fmtLabel(d.t)}</text>}
                </g>
              );
            })}
          </svg>
          {hover !== null && series[hover] && (
            <div className="chart-tooltip" style={{ left: Math.min(Math.max(0, PAD.l + slot * hover + slot / 2 + 12), W - 170), top: 0 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>{fmtFull(series[hover].t)}</div>
              {SERIES.map((s) => (
                <div key={s.key} className="tt-row"><span className="legend-swatch" style={{ background: s.color }} /><span>{s.label}</span><span>{series[hover][s.key]}</span></div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function niceStep(raw) {
  if (raw <= 1) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

function roundedTop(x, y, w, h, r) {
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}
