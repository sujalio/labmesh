import express from 'express';
import { createHealthRouter } from './routes/health.routes.js';

export function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    '/health',
    createHealthRouter({
      dbChecker: options.dbChecker,
      readinessTimeoutMs: options.readinessTimeoutMs,
    })
  );
  return app;
}
