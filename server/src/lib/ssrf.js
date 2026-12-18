import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * SSRF guard: users choose the target URL, and our server makes the request.
 * Without this, anyone could point an endpoint at http://169.254.169.254 (cloud metadata)
 * or internal services and read the response in the dashboard.
 */

function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

const V4_BLOCKS = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [ipv4ToInt(base), bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0]);

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some(([base, mask]) => ((n & mask) >>> 0) === base);
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return lower === '::1' || lower === '::' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower);
  }
  return true; // unknown format: refuse
}

/**
 * Throws if the URL is not an allowed delivery target.
 * opts.allowPrivate: skip the IP check (local development)
 * opts.allowHosts: hostnames always allowed (our own built-in test target)
 */
export async function assertSafeTarget(rawUrl, { allowPrivate = false, allowHosts = [], lookup = dns.lookup } = {}) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error('Target URL is not a valid URL'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Target URL must use http or https');
  if (url.username || url.password) throw new Error('Target URL must not contain credentials');
  if (allowPrivate || allowHosts.includes(url.host)) return url;

  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => {
    throw new Error(`Could not resolve host ${host}`);
  });
  if (addrs.some((a) => isPrivateIp(a.address))) {
    throw new Error('Target URL points to a private or reserved network address');
  }
  return url;
}
