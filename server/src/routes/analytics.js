import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { ah, parse } from '../lib/http.js';

const router = Router();
const RANGES = { '24h': { interval: '24 hours', bucket: 'hour', step: '1 hour' }, '7d': { interval: '7 days', bucket: 'day', step: '1 day' } };

router.get('/overview', ah(async (req, res) => {
  const { range, endpointId } = parse(z.object({ range: z.enum(['24h', '7d']).optional().default('24h'), endpointId: z.string().uuid().optional() }), req.query);
  const r = RANGES[range];
  const vals = [req.userId];
  let epFilter = '';
  if (endpointId) { vals.push(endpointId); epFilter = `AND p.id = $${vals.length}`; }

  const scope = `FROM webhook_events e JOIN endpoints p ON p.id = e.endpoint_id
                 WHERE p.user_id = $1 ${epFilter} AND e.received_at > now() - interval '${r.interval}'`;

  const [totals, latency, series, codes] = await Promise.all([
    query(`SELECT count(*) AS received,
                  count(*) FILTER (WHERE status = 'success') AS success,
                  count(*) FILTER (WHERE status = 'failed') AS retrying,
                  count(*) FILTER (WHERE status = 'dead') AS dead,
                  count(*) FILTER (WHERE status IN ('pending', 'held')) AS pending,
                  count(*) FILTER (WHERE signature_valid IS FALSE) AS invalid_signatures
           ${scope}`, vals),
    query(`SELECT round(avg(a.latency_ms))::int AS avg,
                  percentile_cont(0.95) WITHIN GROUP (ORDER BY a.latency_ms)::int AS p95,
                  count(*) AS attempts
             FROM delivery_attempts a JOIN webhook_events e ON e.id = a.event_id JOIN endpoints p ON p.id = e.endpoint_id
            WHERE p.user_id = $1 ${epFilter} AND a.attempted_at > now() - interval '${r.interval}'`, vals),
    query(`WITH buckets AS (
             SELECT generate_series(date_trunc('${r.bucket}', now() - interval '${r.interval}') + interval '${r.step}',
                                    date_trunc('${r.bucket}', now()), interval '${r.step}') AS t)
           SELECT b.t,
                  count(e.id) FILTER (WHERE e.status = 'success') AS success,
                  count(e.id) FILTER (WHERE e.status IN ('failed', 'dead')) AS failed,
                  count(e.id) FILTER (WHERE e.status NOT IN ('success', 'failed', 'dead')) AS other
             FROM buckets b
             LEFT JOIN (SELECT e.* ${scope}) e ON date_trunc('${r.bucket}', e.received_at) = b.t
            GROUP BY b.t ORDER BY b.t`, vals),
    query(`SELECT COALESCE(a.response_status::text, 'error') AS code, count(*) AS count
             FROM delivery_attempts a JOIN webhook_events e ON e.id = a.event_id JOIN endpoints p ON p.id = e.endpoint_id
            WHERE p.user_id = $1 ${epFilter} AND a.attempted_at > now() - interval '${r.interval}'
            GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, vals),
  ]);

  const t = totals.rows[0];
  const finished = t.success + t.dead;
  res.json({
    range,
    received: t.received,
    success: t.success,
    retrying: t.retrying,
    dead: t.dead,
    pending: t.pending,
    invalidSignatures: t.invalid_signatures,
    successRate: finished ? Math.round((t.success / finished) * 1000) / 10 : null,
    avgLatencyMs: latency.rows[0].avg,
    p95LatencyMs: latency.rows[0].p95,
    attempts: latency.rows[0].attempts,
    series: series.rows.map((row) => ({ t: row.t, success: row.success, failed: row.failed, other: row.other })),
    statusCodes: codes.rows,
  });
}));

export default router;
