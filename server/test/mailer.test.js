import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendMail, buildBrevoRequest } from '../src/lib/mailer.js';

const msg = { to: 'user@example.com', toName: 'User', subject: 'Hi', text: 'plain', html: '<p>html</p>' };

test('brevo request uses HTTPS API (port 443), not SMTP', () => {
  const r = buildBrevoRequest(msg, { apiKey: 'k', from: 'me@example.com', fromName: 'HookRelay' });
  assert.equal(r.url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(r.init.headers['api-key'], 'k');
  const body = JSON.parse(r.init.body);
  assert.deepEqual(body.to, [{ email: 'user@example.com', name: 'User' }]);
  assert.equal(body.sender.email, 'me@example.com');
});

test('sendMail surfaces provider errors', async () => {
  const fetchImpl = async () => new Response('bad key', { status: 401 });
  await assert.rejects(sendMail(msg, { driver: 'brevo', apiKey: 'x', from: 'a@b.c', fetchImpl }), /401/);
});

test('brevo without api key fails fast', async () => {
  await assert.rejects(sendMail(msg, { driver: 'brevo', from: 'a@b.c' }), /BREVO_API_KEY/);
});

test('mailpit posts to its send API', async () => {
  let called;
  const fetchImpl = async (url, init) => { called = { url, body: JSON.parse(init.body) }; return new Response('{}', { status: 200 }); };
  await sendMail(msg, { driver: 'mailpit', baseUrl: 'http://mailpit:8025', from: 'a@b.c', fromName: 'X', fetchImpl });
  assert.equal(called.url, 'http://mailpit:8025/api/v1/send');
  assert.equal(called.body.To[0].Email, 'user@example.com');
});
