import { query } from '../db/pool.js';
import { config, ownOrigins, ownHosts } from '../config.js';
import { assertSafeTarget } from '../lib/ssrf.js';
import { signOutbound } from '../lib/signatures.js';
import { retryDelay } from '../lib/backoff.js';
import { publish } from '../lib/pubsub.js';
import { eventSummary, EVENT_TYPE_SQL } from './serializers.js';

const MAX_STORED_RESPONSE = 4096;

// Headers we never copy from the original request to the target
const HOP_BY_HOP = new Set([
  'host', 'connection', 'content-length', 'transfer-encoding', 'keep-alive', 'upgrade', 'expect',
  'proxy-connection', 'te', 'trailer', 'accept-encoding', 'x-forwarded-for', 'x-forwarded-proto',
  'x-forwarded-host', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip', 'forwarded', 'cookie',
]);

class DeliveryError extends Error {
  constructor(message, retryDelayMs) {
    super(message);
    this.retryDelayMs = retryDelayMs;
  }
}

/** BullMQ custom backoff: use the delay we computed (and stored as next_retry_at). */
export function backoffStrategy(attemptsMade, _type, err) {
  return err?.retryDelayMs ?? retryDelay(attemptsMade, config.retrySchedule);
}


/** Route requests aimed at our own public URL through the internal address, if configured. */
function resolveTarget(targetUrl) {
  if (!config.internalApiUrl) return targetUrl;
  const u = new URL(targetUrl);
  return ownOrigins().includes(u.origin) ? `${config.internalApiUrl}${u.pathname}${u.search}` : targetUrl;
}

/** Build the outgoing request. Exported for unit tests. */
export function buildOutboundRequest(event, endpoint, attemptNumber, nowMs = Date.now()) {
  const headers = {};
  for (const [k, v] of Object.entries(event.headers || {})) {
    if (!HOP_BY_HOP.has(k)) headers[k] = v;
  }
  const ts = Math.floor(nowMs / 1000);
  const msgId = `msg_${event.id}`;
  headers['user-agent'] = 'HookRelay/1.0 (+webhook forwarder)';
  headers['webhook-id'] = msgId;
  headers['webhook-timestamp'] = String(ts);
  headers['webhook-signature'] = signOutbound(endpoint.signing_secret, msgId, ts, event.raw_body);
  headers['x-hookrelay-event-id'] = event.id;
  headers['x-hookrelay-attempt'] = String(attemptNumber);
  const hasBody = !['GET', 'HEAD'].includes(event.method);
  return { method: event.method, headers, body: hasBody ? event.raw_body : undefined };
}

async function finish(userId, eventId) {
  const { rows } = await query(
    `SELECT e.*, ${EVENT_TYPE_SQL} AS event_type FROM webhook_events e WHERE e.id = $1`, [eventId],
  );
  if (rows[0]) await publish(userId, { type: 'event.updated', event: eventSummary(rows[0]) });
}

/** BullMQ processor. Throwing = BullMQ schedules the next retry (if attempts remain). */
export async function processDelivery(job) {
  const { eventId, trigger } = job.data;
  const { rows } = await query(
    `SELECT e.*, p.user_id, p.target_url, p.is_active, p.signing_secret, p.timeout_ms
       FROM webhook_events e JOIN endpoints p ON p.id = e.endpoint_id
      WHERE e.id = $1`,
    [eventId],
  );
  const event = rows[0];
  if (!event) return { skipped: 'event deleted' };
  if (event.job_id && event.job_id !== job.id) return { skipped: 'superseded by newer job' };

  if (!event.target_url) {
    await query(`UPDATE webhook_events SET status='skipped', next_retry_at=NULL, completed_at=now() WHERE id=$1`, [eventId]);
    await finish(event.user_id, eventId);
    return { skipped: 'no target url' };
  }
  // Paused endpoints keep their events on hold; resuming re-queues them
  if (!event.is_active && trigger === 'auto') {
    await query(`UPDATE webhook_events SET status='held', next_retry_at=NULL WHERE id=$1`, [eventId]);
    await finish(event.user_id, eventId);
    return { held: true };
  }

  const { rows: [{ attempt_count: attemptNumber }] } = await query(
    'UPDATE webhook_events SET attempt_count = attempt_count + 1 WHERE id = $1 RETURNING attempt_count',
    [eventId],
  );

  const req = buildOutboundRequest(event, { signing_secret: event.signing_secret }, attemptNumber);
  const started = performance.now();
  let status = null; let respHeaders = null; let respBody = null; let errorMessage = null;

  try {
    await assertSafeTarget(event.target_url, { allowPrivate: config.allowPrivateTargets, allowHosts: ownHosts() });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), event.timeout_ms || config.deliveryTimeoutMs);
    try {
      const res = await fetch(resolveTarget(event.target_url), { ...req, signal: controller.signal, redirect: 'manual' });
      status = res.status;
      respHeaders = Object.fromEntries(res.headers.entries());
      const text = await res.text();
      respBody = text.length > MAX_STORED_RESPONSE ? `${text.slice(0, MAX_STORED_RESPONSE)}\n…[truncated]` : text;
    } finally {
      clearTimeout(timer);
    }
    if (status < 200 || status >= 300) errorMessage = `Target responded with HTTP ${status}`;
  } catch (err) {
    errorMessage = err.name === 'AbortError'
      ? `Timed out after ${event.timeout_ms || config.deliveryTimeoutMs}ms`
      : (err.cause?.code ? `${err.message} (${err.cause.code})` : err.message);
  }
  const latency = Math.round(performance.now() - started);

  await query(
    `INSERT INTO delivery_attempts
       (event_id, attempt_number, trigger, target_url, response_status, response_headers, response_body, latency_ms, error_message)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [eventId, attemptNumber, trigger, event.target_url, status, respHeaders, respBody, latency, errorMessage],
  );

  if (!errorMessage) {
    await query(
      `UPDATE webhook_events SET status='success', last_response_status=$2, next_retry_at=NULL, completed_at=now() WHERE id=$1`,
      [eventId, status],
    );
    await finish(event.user_id, eventId);
    return { status, latency };
  }

  const isLast = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
  if (isLast) {
    // Dead letter: no more automatic retries. Can still be replayed manually.
    await query(
      `UPDATE webhook_events SET status='dead', last_response_status=$2, next_retry_at=NULL, completed_at=now() WHERE id=$1`,
      [eventId, status],
    );
    await finish(event.user_id, eventId);
    return { dead: true, error: errorMessage };
  }

  const delay = retryDelay(job.attemptsMade + 1, config.retrySchedule);
  await query(
    `UPDATE webhook_events SET status='failed', last_response_status=$2, next_retry_at=now() + ($3 || ' milliseconds')::interval WHERE id=$1`,
    [eventId, status, String(delay)],
  );
  await finish(event.user_id, eventId);
  throw new DeliveryError(errorMessage, delay);
}
