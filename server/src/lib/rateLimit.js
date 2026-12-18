import { redis } from './redis.js';

/**
 * Fixed-window counter. Returns { allowed, remaining, resetSeconds }.
 * Fails open if Redis is down — losing webhooks is worse than a missed limit.
 */
export async function hit(key, limit, windowSeconds = 60) {
  try {
    const bucket = Math.floor(Date.now() / 1000 / windowSeconds);
    const k = `rl:${key}:${bucket}`;
    const count = await redis.incr(k);
    if (count === 1) await redis.expire(k, windowSeconds + 1);
    return { allowed: count <= limit, remaining: Math.max(0, limit - count), resetSeconds: windowSeconds };
  } catch {
    return { allowed: true, remaining: limit, resetSeconds: windowSeconds };
  }
}

/** Express middleware factory keyed by client IP. */
export function ipLimiter(name, limit, windowSeconds = 60) {
  return async (req, res, next) => {
    const r = await hit(`${name}:${req.ip}`, limit, windowSeconds);
    if (!r.allowed) {
      res.set('Retry-After', String(r.resetSeconds));
      return res.status(429).json({ error: 'Too many requests, slow down.' });
    }
    next();
  };
}
