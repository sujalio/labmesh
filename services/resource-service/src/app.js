import express from 'express';
import { createHealthRouter } from './routes/health.routes.js';
import { createResourceRouter } from './routes/resource.routes.js';
import { createResourceRepository } from './repositories/resource.repository.js';
import { createResourceService } from './services/resource.service.js';
import { notFoundHandler, errorHandler } from './middleware/error-handler.js';

export function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.use(
    '/health',
    createHealthRouter({
      dbChecker: options.dbChecker,
      readinessTimeoutMs: options.readinessTimeoutMs,
    })
  );
  if (options.resourceService || options.jwtSecret) {
    const resourceService =
      options.resourceService ||
      createResourceService({
        resourceRepository: options.resourceRepository || createResourceRepository(),
        eventPublisher: options.eventPublisher,
      });
    app.use(
      '/',
      createResourceRouter({
        resourceService,
        jwtSecret: options.jwtSecret,
        tokenRevocationStore: options.tokenRevocationStore,
      })
    );
  }
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
