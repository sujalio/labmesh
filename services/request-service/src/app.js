import express from 'express';
import { createHealthRouter } from './routes/health.routes.js';
import { createRequestRouter } from './routes/request.routes.js';
import { createRequestRepository } from './repositories/request.repository.js';
import { createRequestService } from './services/request.service.js';
import { createSchedulerClient } from './clients/scheduler.client.js';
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
  if (options.requestService || options.jwtSecret) {
    const requestService =
      options.requestService ||
      createRequestService({
        requestRepository: options.requestRepository || createRequestRepository(),
        schedulerClient:
          options.schedulerClient ||
          createSchedulerClient({
            baseUrl: options.schedulerServiceUrl,
            timeoutMs: options.internalRequestTimeoutMs,
          }),
        eventPublisher: options.eventPublisher,
      });
    app.use(
      '/',
      createRequestRouter({
        requestService,
        jwtSecret: options.jwtSecret,
        tokenRevocationStore: options.tokenRevocationStore,
      })
    );
  }
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
