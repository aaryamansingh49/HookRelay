import crypto from 'node:crypto';

/**
 * Incoming signature verification for common providers.
 * All comparisons are constant-time. Signatures are always computed over the RAW body.
 * Returns { valid: true | false | null, reason }  (null = not checked).
 */

const hmac = (secret, data, enc = 'hex') => crypto.createHmac('sha256', secret).update(data, 'utf8').digest(enc);

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

const STRIPE_TOLERANCE_SECONDS = 300;

export const PROVIDERS = {
  generic: {
    label: 'Generic HMAC-SHA256',
    headers: ['x-signature', 'x-webhook-signature', 'x-hub-signature-256'],
    verify({ secret, headers, rawBody }) {
      const name = this.headers.find((h) => headers[h]);
      if (!name) return { valid: false, reason: `Missing signature header (${this.headers.join(' / ')})` };
      const got = String(headers[name]).replace(/^sha256=/i, '').trim();
      const hex = hmac(secret, rawBody, 'hex');
      const b64 = hmac(secret, rawBody, 'base64');
      return safeEqual(got.toLowerCase(), hex) || safeEqual(got, b64)
        ? { valid: true, reason: `HMAC-SHA256 matched (${name})` }
        : { valid: false, reason: `HMAC-SHA256 mismatch (${name})` };
    },
    sign: (secret, rawBody) => ({ 'x-signature': `sha256=${hmac(secret, rawBody)}` }),
  },

  github: {
    label: 'GitHub',
    verify({ secret, headers, rawBody }) {
      const got = headers['x-hub-signature-256'];
      if (!got) return { valid: false, reason: 'Missing X-Hub-Signature-256 header' };
      return safeEqual(String(got).trim(), `sha256=${hmac(secret, rawBody)}`)
        ? { valid: true, reason: 'GitHub signature matched' }
        : { valid: false, reason: 'GitHub signature mismatch' };
    },
    sign: (secret, rawBody) => ({ 'x-hub-signature-256': `sha256=${hmac(secret, rawBody)}` }),
  },

  stripe: {
    label: 'Stripe',
    verify({ secret, headers, rawBody, now = Date.now() }) {
      const header = headers['stripe-signature'];
      if (!header) return { valid: false, reason: 'Missing Stripe-Signature header' };
      const parts = String(header).split(',').map((p) => p.trim().split('='));
      const t = parts.find(([k]) => k === 't')?.[1];
      const v1s = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
      if (!t || v1s.length === 0) return { valid: false, reason: 'Malformed Stripe-Signature header' };
      const expected = hmac(secret, `${t}.${rawBody}`);
      if (!v1s.some((v) => safeEqual(v, expected))) return { valid: false, reason: 'Stripe signature mismatch' };
      const age = Math.abs(Math.floor(now / 1000) - Number(t));
      if (!(age <= STRIPE_TOLERANCE_SECONDS)) {
        return { valid: false, reason: `Timestamp outside ${STRIPE_TOLERANCE_SECONDS}s tolerance (possible replay attack)` };
      }
      return { valid: true, reason: 'Stripe signature matched' };
    },
    sign: (secret, rawBody, now = Date.now()) => {
      const t = Math.floor(now / 1000);
      return { 'stripe-signature': `t=${t},v1=${hmac(secret, `${t}.${rawBody}`)}` };
    },
  },

  razorpay: {
    label: 'Razorpay',
    verify({ secret, headers, rawBody }) {
      const got = headers['x-razorpay-signature'];
      if (!got) return { valid: false, reason: 'Missing X-Razorpay-Signature header' };
      return safeEqual(String(got).trim(), hmac(secret, rawBody))
        ? { valid: true, reason: 'Razorpay signature matched' }
        : { valid: false, reason: 'Razorpay signature mismatch' };
    },
    sign: (secret, rawBody) => ({ 'x-razorpay-signature': hmac(secret, rawBody) }),
  },

  shopify: {
    label: 'Shopify',
    verify({ secret, headers, rawBody }) {
      const got = headers['x-shopify-hmac-sha256'];
      if (!got) return { valid: false, reason: 'Missing X-Shopify-Hmac-Sha256 header' };
      return safeEqual(String(got).trim(), hmac(secret, rawBody, 'base64'))
        ? { valid: true, reason: 'Shopify signature matched' }
        : { valid: false, reason: 'Shopify signature mismatch' };
    },
    sign: (secret, rawBody) => ({ 'x-shopify-hmac-sha256': hmac(secret, rawBody, 'base64') }),
  },
};

export function verifySignature({ provider = 'generic', secret, headers, rawBody, now }) {
  if (!secret) return { valid: null, reason: 'No secret configured — signature not checked' };
  const p = PROVIDERS[provider] ?? PROVIDERS.generic;
  try {
    return p.verify.call(p, { secret, headers, rawBody, now });
  } catch (err) {
    return { valid: false, reason: `Verification error: ${err.message}` };
  }
}

/** Produce the headers a provider would send — used by dashboard "test fire". */
export function signLikeProvider(provider, secret, rawBody, now) {
  const p = PROVIDERS[provider] ?? PROVIDERS.generic;
  return p.sign(secret, rawBody, now);
}

/** Idempotency key: the provider's own delivery/event id, so retries from the provider are detected. */
export function extractIdempotencyKey(provider, headers, payload) {
  const h = (k) => (headers[k] ? String(headers[k]) : null);
  switch (provider) {
    case 'github': return h('x-github-delivery');
    case 'stripe': return typeof payload?.id === 'string' && payload.id.startsWith('evt_') ? payload.id : null;
    case 'razorpay': return h('x-razorpay-event-id');
    case 'shopify': return h('x-shopify-webhook-id') || h('x-shopify-event-id');
    default: return h('idempotency-key') || h('x-idempotency-key') || h('webhook-id');
  }
}

/**
 * Sign what WE forward, using the Standard Webhooks spec (https://www.standardwebhooks.com),
 * so the receiving app can prove the request came from HookRelay.
 * Signature = base64(HMAC-SHA256(key, `${id}.${timestamp}.${body}`)), key = base64-decoded part after "whsec_".
 */
export function signOutbound(signingSecret, msgId, timestampSeconds, body) {
  const key = Buffer.from(signingSecret.replace(/^whsec_/, ''), 'base64');
  const sig = crypto.createHmac('sha256', key).update(`${msgId}.${timestampSeconds}.${body}`).digest('base64');
  return `v1,${sig}`;
}
