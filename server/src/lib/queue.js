import { Queue } from 'bullmq';
import { createRedis } from './redis.js';
import { query } from '../db/pool.js';

export const QUEUE_NAME = 'deliveries';

let queue;
export function getQueue() {
  if (!queue) {
    queue = new Queue(QUEUE_NAME, {
      connection: createRedis('queue'),
      defaultJobOptions: {
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 5000 },
      },
    });
  }
  return queue;
}

/**
 * Queue a delivery for an event and record the job as the event's current owner.
 * trigger 'auto'  -> attempts = maxRetries + 1 with custom exponential backoff
 * trigger 'manual'-> single attempt (1-click replay)
 */
export async function enqueueDelivery(eventId, { trigger = 'auto', maxRetries = 5 } = {}) {
  const q = getQueue();

  // Cancel a pending automatic retry so a manual replay can't double-deliver
  const { rows } = await query('SELECT job_id FROM webhook_events WHERE id = $1', [eventId]);
  const oldJobId = rows[0]?.job_id;
  if (oldJobId) {
    const old = await q.getJob(oldJobId).catch(() => null);
    if (old && (await old.isDelayed().catch(() => false))) await old.remove().catch(() => {});
  }

  const job = await q.add(
    'deliver',
    { eventId, trigger },
    trigger === 'manual'
      ? { attempts: 1 }
      : { attempts: maxRetries + 1, backoff: { type: 'custom' } },
  );
  await query(
    `UPDATE webhook_events SET job_id = $2, status = 'pending', next_retry_at = NULL, completed_at = NULL WHERE id = $1`,
    [eventId, job.id],
  );
  return job;
}
