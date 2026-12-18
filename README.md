# HookRelay — Webhook Testing & Replay Debugger

Postman sends requests **out**. HookRelay catches webhooks coming **in** (Razorpay, Stripe, GitHub, Shopify, Zoho Flow, …), shows you exactly what arrived, verifies the signature, forwards it to your app, retries when your app is down, and lets you replay any event with one click.

```
                       ┌──────────────────────────── HookRelay ───────────────────────────────┐
 Razorpay / Stripe /   │                                                                      │
 GitHub / Zoho Flow ──►│  POST /hook/:slug ──► verify HMAC ──► INSERT event ──► queue job     │
                       │        │               (raw bytes)     (Postgres)      (BullMQ/Redis) │
                       │        └─► 200 OK in ms                                   │          │
                       │                                                           ▼          │
                       │                         Worker ──► POST target URL (signed, timeout) │──► Your app
                       │                           │  2xx → delivered                         │
                       │                           │  else → retry 10s · 1m · 5m · 30m · 2h   │
                       │                           │  out of retries → dead letter           │
                       │                           ▼                                          │
                       │                 Redis pub/sub ──► SSE /api/stream ──► Dashboard (live)│
                       └──────────────────────────────────────────────────────────────────────┘
```

## Features

| | |
|---|---|
| **Fast ingestion** | Raw body + headers saved, `200 OK` returned before any forwarding happens. Any HTTP method, any content type (JSON, form, XML, text). |
| **Signature verification** | Built-in schemes for **Generic HMAC-SHA256, GitHub, Stripe (with 5-min replay window), Razorpay, Shopify**. Verified / Invalid / Not checked badge + exact reason. |
| **Reliable delivery** | BullMQ worker, exponential backoff with jitter, per-endpoint max retries and timeout, dead letter queue. |
| **Replay** | 1-click replay of any event, bulk "replay all dead letters", copy any event as cURL (for target, ingest URL or localhost). |
| **Duplicate detection** | Uses the provider's own delivery id (`X-GitHub-Delivery`, Stripe `evt_…`, `X-Razorpay-Event-Id`, `Idempotency-Key`, …) so provider retries aren't forwarded twice. |
| **Pause / resume** | Paused endpoints still accept and store webhooks; resuming delivers the held ones in order. |
| **Inspect-only mode** | Leave the target URL empty to use it like RequestBin / webhook.site. |
| **Outbound signing** | Forwarded requests carry `webhook-id`, `webhook-timestamp`, `webhook-signature` ([Standard Webhooks](https://www.standardwebhooks.com)) so your app can prove the request came from HookRelay. |
| **Live dashboard** | Server-Sent Events: new webhooks and status changes appear instantly. KPIs, delivery chart, status-code breakdown, search & filters. |
| **Built-in test target** | `/api/test-target?mode=success|fail|random&failRate=0.3&delay=2000&status=503` to exercise retries without a real server. |
| **Accounts** | JWT auth, password show/hide, **forgot password via email** (hashed one-time token, 30-min expiry, resetting signs out every other session). |
| **Safety** | SSRF guard (blocks private/metadata IPs as targets), per-endpoint ingest rate limit, login rate limit, 1 MB body cap, automatic retention cleanup. |

## Run locally

### Option A — Docker (one command)

```bash
docker compose up --build
```

Open **http://localhost:8080**. Webhooks go to `http://localhost:8080/hook/<slug>`.
Password-reset emails land in the local test inbox at **http://localhost:8025** (Mailpit — nothing is really sent).

### Option B — Node (for development, hot reload)

Needs Node 20+. Start only Postgres and Redis with Docker (or point to Neon/Upstash):

```bash
docker compose up -d postgres redis          # host ports 5434 and 6380

cd server
cp .env.example .env                          # set JWT_SECRET
npm install
npm run dev                                   # API + worker on :4000

cd ../web
npm install
npm run dev                                   # dashboard on :5173 (proxies /api and /hook)
```

Tests: `cd server && npm test` (signature schemes, SSRF guard, backoff).

## Try it

1. Sign up, click **New endpoint**, pick a source, and click **Random 200/500** to use the built-in test target.
2. Click **Send test**, or:
   ```bash
   BODY='{"event":"payment.captured","payload":{"amount":5000}}'
   SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac 'your_secret' | awk '{print $NF}')
   curl -X POST http://localhost:8080/hook/<slug> \
     -H 'Content-Type: application/json' -H "X-Razorpay-Signature: $SIG" -d "$BODY"
   ```
3. Watch it appear live, fail, retry, and go to the dead letter queue; then hit **Replay**.

**Real providers:** they need a public URL. Deploy (below), or tunnel your local API with `ngrok http 8080`.
- GitHub: repo → Settings → Webhooks → Payload URL = ingest URL, content type `application/json`, secret = endpoint secret.
- Stripe test mode: Developers → Webhooks → add endpoint, copy the `whsec_…` signing secret into the endpoint.
- Razorpay test mode: Settings → Webhooks → add URL + secret.

## Verifying HookRelay's signature in your app

```js
import crypto from 'node:crypto';

function verifyHookRelay(req, rawBody, signingSecret /* whsec_... from Edit endpoint */) {
  const id = req.headers['webhook-id'];
  const ts = req.headers['webhook-timestamp'];
  const key = Buffer.from(signingSecret.replace(/^whsec_/, ''), 'base64');
  const expected = crypto.createHmac('sha256', key).update(`${id}.${ts}.${rawBody}`).digest('base64');
  const fresh = Math.abs(Date.now() / 1000 - Number(ts)) < 300;
  return fresh && req.headers['webhook-signature'].split(' ').some((s) => s === `v1,${expected}`);
}
```
Any [Standard Webhooks library](https://github.com/standard-webhooks/standard-webhooks) works too.

## Forgot password & email

Emails are sent over **HTTPS APIs, never SMTP**. Render's free web services block outbound SMTP ports (25/465/587) since Sept 2025, and Railway's hobby plan does too, so Nodemailer/SMTP works on localhost and then times out after deploy. Port 443 is never blocked.

| `MAIL_DRIVER` | Use for | Setup |
|---|---|---|
| `mailpit` | local / Docker | nothing — open http://localhost:8025 |
| `brevo` | deploy (free: 300 emails/day) | Brevo account → add & verify a sender email → SMTP & API → create API key → set `BREVO_API_KEY`, `MAIL_FROM` (the verified sender), `APP_URL` (your dashboard URL) |
| `console` | no email at all | reset link is printed in the server logs |

Without your own domain, Brevo rewrites a `@gmail.com` sender to a Brevo address, and Gmail/Outlook often put those emails in **Spam**. The "Check your email" screen tells users to check Spam. Verify your own domain in Brevo (DKIM + DMARC) to land in the inbox.

## Deploy for free

| Piece | Service | Notes |
|---|---|---|
| Postgres | **Neon** or Supabase | Set `DATABASE_SSL=true`. Schema is created automatically on boot. |
| Redis | **Upstash** | Use the `rediss://` URL. |
| API + worker | **Render** web service (root `server`, start `npm start`) | Keep `RUN_WORKER=true` — Render has no free background workers, so the worker runs inside the API process. |
| Dashboard | **Vercel** / Netlify (root `web`) | Set `VITE_API_URL=https://your-api.onrender.com`, and add the Vercel URL to the API's `CORS_ORIGINS`. |

API env vars: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `MAIL_DRIVER=brevo`, `BREVO_API_KEY`, `MAIL_FROM`, `APP_URL`, `PUBLIC_API_URL` (your Render URL — used to build ingest URLs), `CORS_ORIGINS`, `ALLOW_PRIVATE_TARGETS=false`. See [server/.env.example](server/.env.example).

**Free-tier caveats (worth knowing):**
- **Render free sleeps after ~15 min idle.** The first webhook after a nap waits ~30-50 s for a cold start; most providers time out sooner and retry later, so nothing is lost, but the first delivery is late. A free uptime pinger hitting `/health` every 10 min keeps it awake.
- **Upstash free has a monthly command quota.** BullMQ polls Redis; the worker is tuned (`drainDelay: 30`, `stalledInterval: 60s`) to keep idle usage low, but watch the Upstash dashboard.
- **Neon free is 0.5 GB.** Events older than `RETENTION_DAYS` (default 7) are deleted hourly.

## API

| Method | Route | |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | → `{ token, user }` |
| GET | `/api/auth/me` | current user |
| POST | `/api/auth/forgot-password` | always 200 (doesn't reveal if email exists); emails a reset link |
| GET | `/api/auth/reset-password/validate?token=` | `{ valid }` |
| POST | `/api/auth/reset-password` | `{ token, password }` → new session; old sessions revoked |
| GET / POST | `/api/endpoints` | list (with stats) / create |
| GET / PATCH / DELETE | `/api/endpoints/:id` | details + latency stats / update (`isActive`, `rotateSigningSecret`, …) / delete |
| GET / DELETE | `/api/endpoints/:id/events` | `?status=failed,dead&signature=invalid&q=payment&cursor=…` / clear all |
| POST | `/api/endpoints/:id/test-fire` | send a payload through the real pipeline (signed like the provider) |
| POST | `/api/endpoints/:id/replay-dead` | replay the dead letter queue |
| GET | `/api/events/:eventId` | full payload, headers, signature result, attempt history |
| POST | `/api/events/:eventId/replay` | manual replay (cancels a pending automatic retry first) |
| GET | `/api/analytics/overview` | `?range=24h|7d&endpointId=` totals, success rate, avg/p95 latency, time series, status codes |
| GET | `/api/stream` | Server-Sent Events live feed |
| ANY | `/hook/:slug` | public ingest |
| ANY | `/api/test-target` | dummy receiver |
| GET | `/health` | DB + Redis check |

## Data model

- `users` — accounts (`password_changed_at` revokes older JWTs)
- `password_resets` — SHA-256 of the reset token, expiry, used time
- `endpoints` — slug, target URL, provider, inbound secret, outbound signing secret, active, max retries, timeout
- `webhook_events` — method, query, headers, **raw body**, parsed payload, signature result + reason, idempotency key, duplicate flag, status (`pending` · `success` · `failed` (retrying) · `dead` · `held` · `skipped`), attempt count, next retry time
- `delivery_attempts` — attempt #, manual/auto, target URL, response status/headers/body (first 4 KB), latency, error

## Project layout

```
server/  Express API, BullMQ worker, Postgres schema (src/db/schema.sql), unit tests
web/     React + Vite dashboard (design tokens in src/styles/app.css)
docker-compose.yml
```
