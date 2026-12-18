import express, { Router } from 'express';
import { query } from '../db/pool.js';
import { config } from '../config.js';
import { hit } from '../lib/rateLimit.js';
import { ingestEvent, normalizeHeaders } from '../services/ingest.js';

const router = Router();

// Capture the exact bytes, whatever the content type. Never let a JSON parser touch it:
// signatures are computed over the raw body and re-serializing would break them.
const raw = express.raw({ type: () => true, limit: config.maxBodyBytes });

// Accept any method: some providers send GET/HEAD verification pings
router.all('/:slug', raw, async (req, res) => {
  try {
    const { rows } = await query('SELECT * FROM endpoints WHERE slug = $1', [req.params.slug]);
    const endpoint = rows[0];
    if (!endpoint) return res.status(404).json({ error: 'Unknown webhook endpoint' });

    const rl = await hit(`ingest:${endpoint.id}`, config.ingestRateLimitPerMin);
    if (!rl.allowed) {
      res.set('Retry-After', String(rl.resetSeconds));
      return res.status(429).json({ error: 'Rate limit exceeded for this endpoint' });
    }

    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const event = await ingestEvent(endpoint, {
      method: req.method,
      headers: normalizeHeaders(req.headers),
      rawBody,
      queryParams: { ...req.query },
      sourceIp: req.ip,
    });

    // Acknowledge immediately — delivery happens in the background worker
    res.status(200).json({ ok: true, eventId: event.id });
  } catch (err) {
    console.error('[ingest] failed', err);
    // 5xx makes the provider retry later, so nothing is lost if our DB/Redis blips
    res.status(503).json({ error: 'Temporarily unable to accept webhook, please retry' });
  }
});

export default router;
