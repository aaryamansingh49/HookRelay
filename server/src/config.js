const bool = (v, d = false) => (v === undefined ? d : ['1', 'true', 'yes'].includes(String(v).toLowerCase()));
const int = (v, d) => (v === undefined || v === '' ? d : Number.parseInt(v, 10));

const required = ['DATABASE_URL', 'REDIS_URL', 'JWT_SECRET'];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`[config] Missing required env var ${key}. See .env.example`);
    process.exit(1);
  }
}

export const config = {
  port: int(process.env.PORT, 4000),
  databaseUrl: process.env.DATABASE_URL,
  databaseSsl: bool(process.env.DATABASE_SSL),
  redisUrl: process.env.REDIS_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  publicApiUrl: (process.env.PUBLIC_API_URL || `http://localhost:${int(process.env.PORT, 4000)}`).replace(/\/$/, ''),
  // Where this API is reachable from the worker (e.g. http://api:4000 in docker-compose). Targets on
  // PUBLIC_API_URL (like the built-in test target) are rewritten to it, since 'localhost' inside a container is the container.
  internalApiUrl: (process.env.INTERNAL_API_URL || '').replace(/\/$/, ''),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  runWorker: bool(process.env.RUN_WORKER, true),
  allowPrivateTargets: bool(process.env.ALLOW_PRIVATE_TARGETS),
  retentionDays: int(process.env.RETENTION_DAYS, 7),
  ingestRateLimitPerMin: int(process.env.INGEST_RATE_LIMIT_PER_MIN, 120),
  maxBodyBytes: int(process.env.MAX_BODY_BYTES, 1024 * 1024),
  // Retry schedule in ms for automatic retries (attempt 2, 3, ...). Last value repeats.
  retrySchedule: (process.env.RETRY_SCHEDULE_MS || '10000,60000,300000,1800000,7200000')
    .split(',')
    .map((n) => Number.parseInt(n, 10)),
  // ---- Email (password reset) ----
  // console = print link in server logs, mailpit = local test inbox, brevo = real email over HTTPS (works on Render free)
  mailDriver: (process.env.MAIL_DRIVER || 'console').toLowerCase(),
  mailFrom: process.env.MAIL_FROM || 'no-reply@hookrelay.local',
  mailFromName: process.env.MAIL_FROM_NAME || 'HookRelay',
  brevoApiKey: process.env.BREVO_API_KEY || '',
  mailpitUrl: (process.env.MAILPIT_URL || 'http://localhost:8025').replace(/\/$/, ''),
  // Dashboard URL, used to build the reset link in emails
  appUrl: (process.env.APP_URL || (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',')[0]).trim().replace(/\/$/, ''),
  resetTokenTtlMinutes: int(process.env.RESET_TOKEN_TTL_MINUTES, 30),
  deliveryTimeoutMs: int(process.env.DELIVERY_TIMEOUT_MS, 10000),
  workerConcurrency: int(process.env.WORKER_CONCURRENCY, 5),
};

/**
 * Origins that point at this same app: the public API URL (e.g. an ngrok domain) and the dashboard URL.
 * Delivery targets on these (like the built-in test target) are allowed by the SSRF guard and are
 * routed through INTERNAL_API_URL when set, since 'localhost' inside a container is the container.
 */
export const ownOrigins = () => [...new Set([config.publicApiUrl, config.appUrl].filter(Boolean).map((u) => new URL(u).origin))];
export const ownHosts = () => ownOrigins().map((o) => new URL(o).host);
