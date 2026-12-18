import express, { Router } from 'express';

/**
 * Built-in dummy receiver for testing retries without a real server.
 *   ?mode=success          -> always 200
 *   ?mode=fail             -> always 500
 *   ?mode=random (default) -> 50/50  (?failRate=0.7 to tune)
 *   ?status=503            -> force a specific status
 *   ?delay=2000            -> wait before answering (test timeouts), max 30s
 */
const router = Router();

router.all('/', express.raw({ type: () => true, limit: '1mb' }), async (req, res) => {
  const delay = Math.min(Number(req.query.delay) || 0, 30000);
  if (delay) await new Promise((r) => setTimeout(r, delay));

  const mode = String(req.query.mode || 'random');
  const failRate = Math.min(Math.max(Number(req.query.failRate ?? 0.5), 0), 1);
  let status = Number(req.query.status) || null;
  if (!status) {
    if (mode === 'success') status = 200;
    else if (mode === 'fail') status = 500;
    else status = Math.random() < failRate ? 500 : 200;
  }
  const ok = status >= 200 && status < 300;
  res.status(status).json({
    received: ok,
    message: ok ? 'Test target accepted the webhook' : 'Test target simulated a failure',
    status,
    bytes: Buffer.isBuffer(req.body) ? req.body.length : 0,
    attempt: req.headers['x-hookrelay-attempt'] ?? null,
    at: new Date().toISOString(),
  });
});

export default router;
