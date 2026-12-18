import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retryDelay } from '../src/lib/backoff.js';

const schedule = [10_000, 60_000, 300_000];

test('follows the schedule without jitter', () => {
  const mid = () => 0.5; // jitter factor 0
  assert.equal(retryDelay(1, schedule, mid), 10_000);
  assert.equal(retryDelay(2, schedule, mid), 60_000);
  assert.equal(retryDelay(3, schedule, mid), 300_000);
  assert.equal(retryDelay(9, schedule, mid), 300_000); // last value repeats
});

test('jitter stays within ±20%', () => {
  for (let i = 0; i < 200; i++) {
    const d = retryDelay(2, schedule);
    assert.ok(d >= 48_000 && d <= 72_000, String(d));
  }
});
