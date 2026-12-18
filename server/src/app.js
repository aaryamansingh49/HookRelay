import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { config } from './config.js';
import { query } from './db/pool.js';
import { redis } from './lib/redis.js';
import { requireAuth } from './middleware/auth.js';
import { notFound, errorHandler } from './middleware/error.js';
import authRoutes from './routes/auth.js';
import endpointRoutes from './routes/endpoints.js';
import eventRoutes from './routes/events.js';
import hookRoutes from './routes/hooks.js';
import analyticsRoutes from './routes/analytics.js';
import testTargetRoutes from './routes/testTarget.js';
import { streamHandler } from './routes/stream.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind Render/Railway/nginx: real client IP for rate limits
  app.disable('x-powered-by');
  app.use(helmet());

  // Public ingestion: any origin, raw body, mounted before the JSON parser
  app.use('/hook', hookRoutes);
  app.use('/api/test-target', testTargetRoutes);

  app.use(cors({ origin: config.corsOrigins, credentials: false }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', async (_req, res) => {
    const [db, rd] = await Promise.allSettled([query('SELECT 1'), redis.ping()]);
    const ok = db.status === 'fulfilled' && rd.status === 'fulfilled';
    res.status(ok ? 200 : 503).json({ ok, db: db.status === 'fulfilled', redis: rd.status === 'fulfilled' });
  });

  app.use('/api/auth', authRoutes);
  app.get('/api/stream', requireAuth, streamHandler);
  app.use('/api/endpoints', requireAuth, endpointRoutes);
  app.use('/api/events', requireAuth, eventRoutes);
  app.use('/api/analytics', requireAuth, analyticsRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
