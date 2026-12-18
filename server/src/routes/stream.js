import { subscribe } from '../lib/pubsub.js';

/**
 * Server-Sent Events: one-way live feed (server -> browser). Simpler than WebSockets,
 * works through most proxies, auto-reconnects. The dashboard reads it with fetch()
 * so the JWT travels in the Authorization header instead of the URL.
 */
export async function streamHandler(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // disable nginx buffering
  });
  res.write('retry: 3000\n\n');
  res.write(`event: ready\ndata: {}\n\n`);

  const send = (msg) => res.write(`event: ${msg.type}\ndata: ${JSON.stringify(msg)}\n\n`);
  const unsubscribe = await subscribe(req.userId, send);
  // Heartbeat keeps idle connections alive through proxies (Render/Heroku drop after ~55s)
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}
