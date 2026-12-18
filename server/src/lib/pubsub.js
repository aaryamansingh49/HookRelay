import { redis, createRedis } from './redis.js';

// API and worker may be different processes, so live updates go through Redis pub/sub.
const channel = (userId) => `live:user:${userId}`;

export async function publish(userId, message) {
  try {
    await redis.publish(channel(userId), JSON.stringify(message));
  } catch (err) {
    console.error('[pubsub] publish failed', err.message);
  }
}

/** One subscriber connection per process, fanned out to in-memory listeners. */
const listeners = new Map(); // userId -> Set<fn>
let sub;

function ensureSubscriber() {
  if (sub) return sub;
  sub = createRedis('sub');
  sub.on('message', (ch, raw) => {
    const userId = ch.slice('live:user:'.length);
    const set = listeners.get(userId);
    if (!set) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    for (const fn of set) fn(msg);
  });
  return sub;
}

export async function subscribe(userId, fn) {
  const s = ensureSubscriber();
  let set = listeners.get(userId);
  if (!set) {
    set = new Set();
    listeners.set(userId, set);
    await s.subscribe(channel(userId));
  }
  set.add(fn);
  return async () => {
    set.delete(fn);
    if (set.size === 0) {
      listeners.delete(userId);
      await s.unsubscribe(channel(userId)).catch(() => {});
    }
  };
}
