import { Router } from 'express';
import { query } from '../db/pool.js';
import { ah, HttpError } from '../lib/http.js';
import { enqueueDelivery } from '../lib/queue.js';
import { publish } from '../lib/pubsub.js';
import { eventFull, eventSummary, EVENT_TYPE_SQL } from '../services/serializers.js';

const router = Router();

async function loadOwnedEvent(userId, eventId) {
  const { rows } = await query(
    `SELECT e.*, ${EVENT_TYPE_SQL} AS event_type, p.user_id, p.target_url
       FROM webhook_events e JOIN endpoints p ON p.id = e.endpoint_id
      WHERE e.id = $1 AND p.user_id = $2`,
    [eventId, userId],
  );
  if (!rows[0]) throw new HttpError(404, 'Event not found');
  return rows[0];
}

router.get('/:eventId', ah(async (req, res) => {
  const event = await loadOwnedEvent(req.userId, req.params.eventId);
  const { rows: attempts } = await query(
    'SELECT * FROM delivery_attempts WHERE event_id = $1 ORDER BY attempt_number DESC', [event.id],
  );
  res.json({ event: eventFull(event, attempts) });
}));

// 1-click manual replay: one immediate attempt, works even for dead/skipped/held events
router.post('/:eventId/replay', ah(async (req, res) => {
  const event = await loadOwnedEvent(req.userId, req.params.eventId);
  if (!event.target_url) throw new HttpError(400, 'This endpoint has no target URL (inspect-only mode). Add one to replay.');
  await enqueueDelivery(event.id, { trigger: 'manual' });
  const { rows } = await query(`SELECT e.*, ${EVENT_TYPE_SQL} AS event_type FROM webhook_events e WHERE e.id = $1`, [event.id]);
  await publish(req.userId, { type: 'event.updated', event: eventSummary(rows[0]) });
  res.status(202).json({ event: eventSummary(rows[0]) });
}));

export default router;
