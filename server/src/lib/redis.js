import IORedis from 'ioredis';
import { config } from '../config.js';

/** Create a connection. BullMQ requires maxRetriesPerRequest: null. */
export function createRedis(name) {
  const conn = new IORedis(config.redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    // Upstash uses rediss:// — ioredis handles TLS from the URL scheme
  });
  conn.on('error', (err) => console.error(`[redis:${name}]`, err.message));
  return conn;
}

// Shared connection for ordinary commands (rate limits, publish)
export const redis = createRedis('main');
