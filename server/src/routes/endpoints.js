import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { config, ownHosts } from '../config.js';
import { ah, parse, HttpError } from '../lib/http.js';
import { randomSlug, newSigningSecret } from '../lib/ids.js';
import { assertSafeTarget } from '../lib/ssrf.js';
import { signLikeProvider, PROVIDERS } from '../lib/signatures.js';
import { enqueueDelivery } from '../lib/queue.js';
import { ingestEvent } from '../services/ingest.js';
import { endpointOut, eventSummary, EVENT_TYPE_SQL } from '../services/serializers.js';

const router = Router();
const MAX_ENDPOINTS_PER_USER = 25;

const STATS_SQL = `
  SELECT p.*, json_build_object(
    'total', COALESCE(s.total, 0), 'last24h', COALESCE(s.last24h, 0),
    'success', COALESCE(s.success, 0), 'failed', COALESCE(s.failed, 0), 'dead', COALESCE(s.dead, 0),
    'pending', COALESCE(s.pending, 0), 'held', COALESCE(s.held, 0), 'lastEventAt', s.last_event_at
  ) AS stats
  FROM endpoints p
  LEFT JOIN LATERAL (
    SELECT count(*) AS total,
           count(*) FILTER (WHERE received_at > now() - interval '24 hours') AS last24h,
           count(*) FILTER (WHERE status = 'success') AS success,
           count(*) FILTER (WHERE status = 'failed') AS failed,
           count(*) FILTER (WHERE status = 'dead') AS dead,
           count(*) FILTER (WHERE status = 'pending') AS pending,
           count(*) FILTER (WHERE status = 'held') AS held,
           max(received_at) AS last_event_at
      FROM webhook_events e WHERE e.endpoint_id = p.id
  ) s ON true`;

const optionalUrl = z
  .union([z.string().trim().url('Enter a full URL, e.g. https://example.com/webhooks'), z.literal(''), z.null()])
  .transform((v) => (v ? v : null));
const optionalSecret = z
  .union([z.string().trim().max(500), z.null()])
  .transform((v) => (v ? v : null));
const provider = z.enum(Object.keys(PROVIDERS));

const createSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  targetUrl: optionalUrl.optional().default(null),
  provider: provider.optional().default('generic'),
  secretKey: optionalSecret.optional().default(null),
  maxRetries: z.coerce.number().int().min(0).max(10).optional().default(5),
  timeoutMs: z.coerce.number().int().min(1000).max(30000).optional().default(10000),
});
const updateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  targetUrl: optionalUrl.optional(),
  provider: provider.optional(),
  secretKey: optionalSecret.optional(),
  isActive: z.boolean().optional(),
  maxRetries: z.coerce.number().int().min(0).max(10).optional(),
  timeoutMs: z.coerce.number().int().min(1000).max(30000).optional(),
  rotateSigningSecret: z.boolean().optional(),
});

async function checkTarget(url) {
  if (!url) return;
  try {
    await assertSafeTarget(url, { allowPrivate: config.allowPrivateTargets, allowHosts: ownHosts() });
  } catch (err) {
    throw new HttpError(400, err.message, { targetUrl: err.message });
  }
}

/** Load an endpoint the current user owns, or 404. */
export async function loadOwned(userId, endpointId, withStats = false) {
  const sql = withStats ? `${STATS_SQL} WHERE p.id = $1 AND p.user_id = $2` : 'SELECT * FROM endpoints p WHERE p.id = $1 AND p.user_id = $2';
  const { rows } = await query(sql, [endpointId, userId]);
  if (!rows[0]) throw new HttpError(404, 'Endpoint not found');
  return rows[0];
}

router.get('/', ah(async (req, res) => {
  const { rows } = await query(`${STATS_SQL} WHERE p.user_id = $1 ORDER BY p.created_at DESC`, [req.userId]);
  res.json({ endpoints: rows.map(endpointOut) });
}));

router.post('/', ah(async (req, res) => {
  const body = parse(createSchema, req.body);
  await checkTarget(body.targetUrl);
  const { rows: [{ count }] } = await query('SELECT count(*) FROM endpoints WHERE user_id = $1', [req.userId]);
  if (count >= MAX_ENDPOINTS_PER_USER) throw new HttpError(400, `Limit of ${MAX_ENDPOINTS_PER_USER} endpoints reached`);
  const { rows } = await query(
    `INSERT INTO endpoints (user_id, name, slug, target_url, provider, secret_key, signing_secret, max_retries, timeout_ms)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [req.userId, body.name, randomSlug(), body.targetUrl, body.provider, body.secretKey, newSigningSecret(), body.maxRetries, body.timeoutMs],
  );
  res.status(201).json({ endpoint: endpointOut(rows[0]) });
}));

router.get('/:id', ah(async (req, res) => {
  const ep = await loadOwned(req.userId, req.params.id, true);
  const { rows: [lat] } = await query(
    `SELECT round(avg(a.latency_ms))::int AS avg_latency,
            percentile_cont(0.95) WITHIN GROUP (ORDER BY a.latency_ms)::int AS p95_latency
       FROM delivery_attempts a JOIN webhook_events e ON e.id = a.event_id
      WHERE e.endpoint_id = $1 AND a.attempted_at > now() - interval '7 days'`,
    [ep.id],
  );
  const s = ep.stats;
  const finished = s.success + s.dead;
  ep.stats = { ...s, successRate: finished ? Math.round((s.success / finished) * 1000) / 10 : null, avgLatencyMs: lat.avg_latency, p95LatencyMs: lat.p95_latency };
  res.json({ endpoint: endpointOut(ep) });
}));

router.patch('/:id', ah(async (req, res) => {
  const before = await loadOwned(req.userId, req.params.id);
  const body = parse(updateSchema, req.body);
  if (body.targetUrl !== undefined) await checkTarget(body.targetUrl);

  const map = { name: 'name', targetUrl: 'target_url', provider: 'provider', secretKey: 'secret_key', isActive: 'is_active', maxRetries: 'max_retries', timeoutMs: 'timeout_ms' };
  const sets = []; const vals = [];
  for (const [k, col] of Object.entries(map)) {
    if (body[k] !== undefined) { vals.push(body[k]); sets.push(`${col} = $${vals.length}`); }
  }
  if (body.rotateSigningSecret) { vals.push(newSigningSecret()); sets.push(`signing_secret = $${vals.length}`); }
  if (sets.length === 0) return res.json({ endpoint: endpointOut(before) });

  vals.push(before.id);
  const { rows } = await query(`UPDATE endpoints SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length} RETURNING *`, vals);
  const ep = rows[0];

  // Resumed: deliver everything that was held while paused
  let requeued = 0;
  if (!before.is_active && ep.is_active && ep.target_url) {
    const held = await query(`SELECT id FROM webhook_events WHERE endpoint_id = $1 AND status = 'held' ORDER BY received_at`, [ep.id]);
    for (const { id } of held.rows) await enqueueDelivery(id, { trigger: 'auto', maxRetries: ep.max_retries });
    requeued = held.rowCount;
  }
  res.json({ endpoint: endpointOut(ep), requeued });
}));

router.delete('/:id', ah(async (req, res) => {
  const ep = await loadOwned(req.userId, req.params.id);
  await query('DELETE FROM endpoints WHERE id = $1', [ep.id]);
  res.status(204).end();
}));

// ---- Events of an endpoint ----

const listSchema = z.object({
  status: z.string().optional(), // comma separated
  signature: z.enum(['valid', 'invalid', 'unchecked']).optional(),
  q: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  cursor: z.string().optional(),
});

router.get('/:id/events', ah(async (req, res) => {
  const ep = await loadOwned(req.userId, req.params.id);
  const f = parse(listSchema, req.query);
  const where = ['e.endpoint_id = $1']; const vals = [ep.id];
  const add = (sql, v) => { vals.push(v); where.push(sql.replace('?', `$${vals.length}`)); };

  if (f.status) add('e.status = ANY(?)', f.status.split(',').filter(Boolean));
  if (f.signature === 'valid') where.push('e.signature_valid IS TRUE');
  if (f.signature === 'invalid') where.push('e.signature_valid IS FALSE');
  if (f.signature === 'unchecked') where.push('e.signature_valid IS NULL');
  if (f.q) {
    // Search body text, event type, or an exact event id
    vals.push(`%${f.q.replace(/[%_\\]/g, '\\$&')}%`, f.q);
    const like = `$${vals.length - 1}`; const exact = `$${vals.length}`;
    where.push(`(e.raw_body ILIKE ${like} OR ${EVENT_TYPE_SQL} ILIKE ${like} OR e.id::text = ${exact})`);
  }
  if (f.cursor) {
    const [ts, id] = Buffer.from(f.cursor, 'base64url').toString().split('|');
    vals.push(ts, id);
    where.push(`(e.received_at, e.id) < ($${vals.length - 1}::timestamptz, $${vals.length}::uuid)`);
  }
  vals.push(f.limit + 1);
  const { rows } = await query(
    `SELECT e.id, e.endpoint_id, e.method, e.content_type, e.size_bytes, e.signature_valid, e.is_duplicate, e.status,
            e.attempt_count, e.last_response_status, e.next_retry_at, e.received_at, e.completed_at,
            ${EVENT_TYPE_SQL} AS event_type
       FROM webhook_events e
      WHERE ${where.join(' AND ')}
      ORDER BY e.received_at DESC, e.id DESC
      LIMIT $${vals.length}`,
    vals,
  );
  const hasMore = rows.length > f.limit;
  const page = rows.slice(0, f.limit);
  const last = page.at(-1);
  res.json({
    events: page.map(eventSummary),
    nextCursor: hasMore && last ? Buffer.from(`${last.received_at.toISOString()}|${last.id}`).toString('base64url') : null,
  });
}));

router.delete('/:id/events', ah(async (req, res) => {
  const ep = await loadOwned(req.userId, req.params.id);
  const r = await query('DELETE FROM webhook_events WHERE endpoint_id = $1', [ep.id]);
  res.json({ deleted: r.rowCount });
}));

// Bulk replay of the dead letter queue
router.post('/:id/replay-dead', ah(async (req, res) => {
  const ep = await loadOwned(req.userId, req.params.id);
  if (!ep.target_url) throw new HttpError(400, 'Set a target URL before replaying');
  const { rows } = await query(`SELECT id FROM webhook_events WHERE endpoint_id = $1 AND status = 'dead' ORDER BY received_at LIMIT 500`, [ep.id]);
  for (const { id } of rows) await enqueueDelivery(id, { trigger: 'manual' });
  res.json({ requeued: rows.length });
}));

const testFireSchema = z.object({
  payload: z.union([z.record(z.any()), z.array(z.any()), z.string()]),
  headers: z.record(z.string()).optional().default({}),
  method: z.enum(['POST', 'PUT', 'PATCH']).optional().default('POST'),
  sign: z.boolean().optional().default(true),
});

router.post('/:id/test-fire', ah(async (req, res) => {
  const ep = await loadOwned(req.userId, req.params.id);
  const body = parse(testFireSchema, req.body);
  const rawBody = typeof body.payload === 'string' ? body.payload : JSON.stringify(body.payload);
  const headers = {
    'content-type': 'application/json',
    'user-agent': 'HookRelay-TestFire/1.0',
    ...Object.fromEntries(Object.entries(body.headers).map(([k, v]) => [k.toLowerCase(), v])),
    ...(body.sign && ep.secret_key ? signLikeProvider(ep.provider, ep.secret_key, rawBody) : {}),
  };
  const event = await ingestEvent(ep, { method: body.method, headers, rawBody, queryParams: {}, sourceIp: 'dashboard' });
  res.status(201).json({ event: eventSummary(event) });
}));

export default router;
