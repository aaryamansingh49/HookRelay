import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifySignature, signLikeProvider, signOutbound, extractIdempotencyKey } from '../src/lib/signatures.js';

const body = '{"event":"payment.captured","amount":5000}';
const secret = 'shh_test_secret';

for (const provider of ['generic', 'github', 'stripe', 'razorpay', 'shopify']) {
  test(`${provider}: valid signature verifies`, () => {
    const headers = signLikeProvider(provider, secret, body);
    assert.equal(verifySignature({ provider, secret, headers, rawBody: body }).valid, true);
  });
  test(`${provider}: tampered body fails`, () => {
    const headers = signLikeProvider(provider, secret, body);
    assert.equal(verifySignature({ provider, secret, headers, rawBody: body.replace('5000', '1') }).valid, false);
  });
  test(`${provider}: missing header fails`, () => {
    assert.equal(verifySignature({ provider, secret, headers: {}, rawBody: body }).valid, false);
  });
}

test('no secret => not checked (null)', () => {
  assert.equal(verifySignature({ provider: 'generic', secret: null, headers: {}, rawBody: body }).valid, null);
});

test('stripe: old timestamp rejected (replay protection)', () => {
  const tenMinAgo = Date.now() - 10 * 60 * 1000;
  const headers = signLikeProvider('stripe', secret, body, tenMinAgo);
  const r = verifySignature({ provider: 'stripe', secret, headers, rawBody: body });
  assert.equal(r.valid, false);
  assert.match(r.reason, /tolerance/);
});

test('generic accepts bare hex without sha256= prefix', () => {
  const hex = crypto.createHmac('sha256', secret).update(body).digest('hex');
  assert.equal(verifySignature({ provider: 'generic', secret, headers: { 'x-webhook-signature': hex }, rawBody: body }).valid, true);
});

test('outbound signature follows Standard Webhooks', () => {
  const key = crypto.randomBytes(24);
  const secretStr = `whsec_${key.toString('base64')}`;
  const expected = crypto.createHmac('sha256', key).update(`msg_1.1700000000.${body}`).digest('base64');
  assert.equal(signOutbound(secretStr, 'msg_1', 1700000000, body), `v1,${expected}`);
});

test('idempotency keys', () => {
  assert.equal(extractIdempotencyKey('github', { 'x-github-delivery': 'abc' }, null), 'abc');
  assert.equal(extractIdempotencyKey('stripe', {}, { id: 'evt_123' }), 'evt_123');
  assert.equal(extractIdempotencyKey('generic', {}, {}), null);
});
