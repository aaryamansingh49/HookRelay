import { config } from '../config.js';

export const ingestUrlFor = (slug) => `${config.publicApiUrl}/hook/${slug}`;

export function endpointOut(row) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    ingestUrl: ingestUrlFor(row.slug),
    targetUrl: row.target_url,
    provider: row.provider,
    secretKey: row.secret_key,
    signingSecret: row.signing_secret,
    isActive: row.is_active,
    maxRetries: row.max_retries,
    timeoutMs: row.timeout_ms,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.stats ? { stats: row.stats } : {}),
  };
}

/** Light version for lists and live feed: no body/headers. */
export function eventSummary(row) {
  return {
    id: row.id,
    endpointId: row.endpoint_id,
    method: row.method,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    signatureValid: row.signature_valid,
    isDuplicate: row.is_duplicate,
    status: row.status,
    attemptCount: row.attempt_count,
    lastResponseStatus: row.last_response_status,
    nextRetryAt: row.next_retry_at,
    receivedAt: row.received_at,
    completedAt: row.completed_at,
    eventType: row.event_type ?? null,
  };
}

export function eventFull(row, attempts = []) {
  return {
    ...eventSummary(row),
    query: row.query,
    headers: row.headers,
    rawBody: row.raw_body,
    payload: row.payload,
    sourceIp: row.source_ip,
    signatureReason: row.signature_reason,
    idempotencyKey: row.idempotency_key,
    attempts: attempts.map((a) => ({
      id: a.id,
      attemptNumber: a.attempt_number,
      trigger: a.trigger,
      targetUrl: a.target_url,
      responseStatus: a.response_status,
      responseHeaders: a.response_headers,
      responseBody: a.response_body,
      latencyMs: a.latency_ms,
      errorMessage: a.error_message,
      attemptedAt: a.attempted_at,
    })),
  };
}

/**
 * Best-effort event type for the list view, e.g. "payment.captured", "push", "invoice.paid".
 * Computed in SQL (see EVENT_TYPE_SQL) so lists don't need the full payload.
 */
export const EVENT_TYPE_SQL = `COALESCE(
  e.headers->>'x-github-event',
  e.headers->>'x-shopify-topic',
  e.payload->>'event',
  e.payload->>'type',
  e.payload->>'event_type',
  e.payload->>'action'
)`;
