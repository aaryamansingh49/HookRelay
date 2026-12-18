-- HookRelay schema. Idempotent: safe to run on every boot.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS endpoints (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name           text NOT NULL,
  slug           text NOT NULL UNIQUE,
  -- NULL target = inspect-only mode (RequestBin style), nothing is forwarded
  target_url     text,
  -- Which signature scheme incoming webhooks use
  provider       text NOT NULL DEFAULT 'generic'
                 CHECK (provider IN ('generic', 'github', 'stripe', 'razorpay', 'shopify')),
  -- Secret shared with the third party, used to verify incoming signatures
  secret_key     text,
  -- Our own secret, used to sign what we forward (Standard Webhooks format)
  signing_secret text NOT NULL,
  is_active      boolean NOT NULL DEFAULT true,
  max_retries    integer NOT NULL DEFAULT 5 CHECK (max_retries BETWEEN 0 AND 10),
  timeout_ms     integer NOT NULL DEFAULT 10000 CHECK (timeout_ms BETWEEN 1000 AND 30000),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS endpoints_user_idx ON endpoints (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS webhook_events (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id          uuid NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
  method               text NOT NULL,
  query                jsonb NOT NULL DEFAULT '{}'::jsonb,
  headers              jsonb NOT NULL,
  -- Exact bytes received (as UTF-8 text). Signatures are computed over this, never over re-serialized JSON.
  raw_body             text NOT NULL DEFAULT '',
  -- Parsed body when it is JSON or form-encoded, for viewing and search
  payload              jsonb,
  content_type         text,
  size_bytes           integer NOT NULL DEFAULT 0,
  source_ip            text,
  -- NULL = not checked (no secret configured)
  signature_valid      boolean,
  signature_reason     text,
  idempotency_key      text,
  is_duplicate         boolean NOT NULL DEFAULT false,
  status               text NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'success', 'failed', 'dead', 'held', 'skipped')),
  attempt_count        integer NOT NULL DEFAULT 0,
  -- BullMQ job currently responsible for this event; stale jobs (e.g. superseded by a manual replay) are ignored
  job_id               text,
  last_response_status integer,
  next_retry_at        timestamptz,
  received_at          timestamptz NOT NULL DEFAULT now(),
  completed_at         timestamptz
);
CREATE INDEX IF NOT EXISTS events_endpoint_time_idx ON webhook_events (endpoint_id, received_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS events_endpoint_status_idx ON webhook_events (endpoint_id, status);
CREATE INDEX IF NOT EXISTS events_idem_idx ON webhook_events (endpoint_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS events_received_idx ON webhook_events (received_at);

CREATE TABLE IF NOT EXISTS delivery_attempts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id         uuid NOT NULL REFERENCES webhook_events(id) ON DELETE CASCADE,
  attempt_number   integer NOT NULL,
  trigger          text NOT NULL DEFAULT 'auto' CHECK (trigger IN ('auto', 'manual')),
  target_url       text NOT NULL,
  response_status  integer,
  response_headers jsonb,
  response_body    text,
  latency_ms       integer,
  error_message    text,
  attempted_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attempts_event_idx ON delivery_attempts (event_id, attempt_number);
CREATE INDEX IF NOT EXISTS attempts_time_idx ON delivery_attempts (attempted_at);

-- ---- Password reset ----
-- Tokens issued before this time are rejected, so a reset logs out every old session
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;

CREATE TABLE IF NOT EXISTS password_resets (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- SHA-256 of the token: a leaked DB doesn't give working reset links
  token_hash   text NOT NULL UNIQUE,
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  requested_ip text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets (user_id);
