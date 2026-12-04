import express from 'express';
import { randomUUID } from 'node:crypto';
import { createHealthRouter } from './routes/health.routes.js';
import { createNotificationRouter } from './routes/notification.routes.js';
import { createNotificationService } from './services/notification.service.js';
import { createNotificationRepository } from './repositories/notification.repository.js';
import { errorHandler } from './middleware/error-handler.js';

export function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const supplied = req.get('X-Request-ID');
    req.requestId = supplied && supplied.length <= 200 ? supplied : randomUUID();
    if (!req.get('X-Forwarded-Prefix')) res.setHeader('X-Request-ID', req.requestId);
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use(
    '/health',
    createHealthRouter({
      dbChecker: options.dbChecker,
      readinessTimeoutMs: options.readinessTimeoutMs,
    })
  );
  if (options.jwtSecret) {
    const service =
      options.notificationService ||
      createNotificationService({
        notificationRepository: options.notificationRepository || createNotificationRepository(),
      });
    app.use(
      '/',
      createNotificationRouter({
        service,
        jwtSecret: options.jwtSecret,
        tokenRevocationStore: options.tokenRevocationStore,
      })
    );
    app.use((req, res) =>
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } })
    );
    app.use(errorHandler);
  }
  return app;
}
