import { query } from '../db/pool.js';
import { verifySignature, extractIdempotencyKey } from '../lib/signatures.js';
import { enqueueDelivery } from '../lib/queue.js';
import { publish } from '../lib/pubsub.js';
import { eventSummary, EVENT_TYPE_SQL } from './serializers.js';

function parseBody(rawBody, contentType = '') {
  if (!rawBody) return null;
  const ct = contentType.toLowerCase();
  try {
    if (ct.includes('json') || /^\s*[[{]/.test(rawBody)) return JSON.parse(rawBody);
    if (ct.includes('application/x-www-form-urlencoded')) {
      const obj = Object.fromEntries(new URLSearchParams(rawBody));
      // Some providers (e.g. Slack) wrap JSON in a "payload" form field
      if (typeof obj.payload === 'string') {
        try { obj.payload = JSON.parse(obj.payload); } catch { /* keep string */ }
      }
      return obj;
    }
  } catch { /* not parseable: keep raw only */ }
  return null;
}

/**
 * Persist an incoming webhook and queue it. Kept fast: one INSERT + one queue add,
 * so the third party gets its 200 within milliseconds.
 */
export async function ingestEvent(endpoint, { method, headers, rawBody, queryParams, sourceIp }) {
  const contentType = headers['content-type'] || null;
  const payload = parseBody(rawBody, contentType || '');
  const sig = verifySignature({ provider: endpoint.provider, secret: endpoint.secret_key, headers, rawBody });

  const idempotencyKey = extractIdempotencyKey(endpoint.provider, headers, payload);
  let isDuplicate = false;
  if (idempotencyKey) {
    const dup = await query(
      'SELECT 1 FROM webhook_events WHERE endpoint_id = $1 AND idempotency_key = $2 LIMIT 1',
      [endpoint.id, idempotencyKey],
    );
    isDuplicate = dup.rowCount > 0;
  }

  // Decide what happens to it
  let status = 'pending';
  if (!endpoint.target_url || isDuplicate) status = 'skipped';
  else if (!endpoint.is_active) status = 'held';

  const { rows } = await query(
    `INSERT INTO webhook_events
       (endpoint_id, method, query, headers, raw_body, payload, content_type, size_bytes, source_ip,
        signature_valid, signature_reason, idempotency_key, is_duplicate, status, completed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, CASE WHEN $14 = 'skipped' THEN now() END)
     RETURNING *`,
    [
      endpoint.id, method, queryParams, headers, rawBody, payload === null ? null : JSON.stringify(payload),
      contentType, Buffer.byteLength(rawBody, 'utf8'), sourceIp,
      sig.valid, sig.reason, idempotencyKey, isDuplicate, status,
    ],
  );
  const event = rows[0];

  if (status === 'pending') {
    await enqueueDelivery(event.id, { trigger: 'auto', maxRetries: endpoint.max_retries });
  }

  const { rows: [withType] } = await query(
    `SELECT e.*, ${EVENT_TYPE_SQL} AS event_type FROM webhook_events e WHERE e.id = $1`, [event.id],
  );
  await publish(endpoint.user_id, { type: 'event.created', event: eventSummary(withType) });
  return withType;
}

/** Normalize Node's header object: lowercase keys, arrays joined. */
export function normalizeHeaders(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw)) out[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
  return out;
}
