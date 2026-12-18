const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' });

export function timeAgo(date) {
  if (!date) return '—';
  const s = Math.round((new Date(date).getTime() - Date.now()) / 1000);
  const abs = Math.abs(s);
  if (abs < 5) return 'just now';
  if (abs < 60) return rtf.format(s, 'second');
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  return rtf.format(Math.round(s / 86400), 'day');
}

export const formatDateTime = (d) => (d ? new Date(d).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');

export function formatBytes(n) {
  if (n == null) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const formatMs = (ms) => (ms == null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`);
export const formatNum = (n) => (n == null ? '—' : new Intl.NumberFormat().format(n));
export const codeClass = (code) => (!code ? 'code-err' : code < 300 ? 'code-2xx' : code < 500 ? 'code-4xx' : 'code-5xx');

const PROVIDER_LABELS = { generic: 'Generic HMAC', github: 'GitHub', stripe: 'Stripe', razorpay: 'Razorpay', shopify: 'Shopify' };
export const providerLabel = (p) => PROVIDER_LABELS[p] || p;
export const PROVIDERS = Object.entries(PROVIDER_LABELS).map(([value, label]) => ({ value, label }));

/** Rebuild an event as a cURL command, to reproduce it against localhost. */
export function toCurl(event, url) {
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  const skip = new Set(['host', 'content-length', 'connection', 'accept-encoding', 'x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host', 'x-real-ip', 'via', 'cdn-loop', 'cf-ray', 'cf-connecting-ip']);
  const lines = [`curl -X ${event.method} ${q(url)}`];
  for (const [k, v] of Object.entries(event.headers || {})) if (!skip.has(k)) lines.push(`  -H ${q(`${k}: ${v}`)}`);
  if (event.rawBody) lines.push(`  --data-raw ${q(event.rawBody)}`);
  return lines.join(' \\\n');
}
