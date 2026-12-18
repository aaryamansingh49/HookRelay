import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateIp, assertSafeTarget } from '../src/lib/ssrf.js';

test('private / reserved IPs detected', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', '::ffff:127.0.0.1']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700::1111']) {
    assert.equal(isPrivateIp(ip), false, ip);
  }
});

test('blocks metadata endpoint and hostnames resolving to private IPs', async () => {
  await assert.rejects(assertSafeTarget('http://169.254.169.254/latest/meta-data'));
  const lookup = async () => [{ address: '10.0.0.5' }];
  await assert.rejects(assertSafeTarget('https://internal.example.com', { lookup }));
});

test('allows public targets, allowlisted hosts and dev mode', async () => {
  const lookup = async () => [{ address: '93.184.216.34' }];
  await assertSafeTarget('https://example.com/hook', { lookup });
  await assertSafeTarget('http://localhost:4000/api/test-target', { allowHosts: ['localhost:4000'] });
  await assertSafeTarget('http://127.0.0.1:3000', { allowPrivate: true });
});

test('rejects non-http schemes and credentials', async () => {
  await assert.rejects(assertSafeTarget('file:///etc/passwd'), /http or https/);
  await assert.rejects(assertSafeTarget('http://user:pass@example.com', { allowPrivate: true }), /credentials/);
});
