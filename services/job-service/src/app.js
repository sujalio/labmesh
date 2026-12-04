import express from 'express';
import { createHealthRouter } from './routes/health.routes.js';
import { createJobRouter } from './routes/job.routes.js';
import { createJobRepository } from './repositories/job.repository.js';
import { createJobService } from './services/job.service.js';
import { createWorkerClient } from './clients/worker.client.js';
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
  if (options.jobService || options.jwtSecret) {
    const jobService =
      options.jobService ||
      createJobService({
        jobRepository: options.jobRepository || createJobRepository(),
        workerClient:
          options.workerClient ||
          createWorkerClient({
            baseUrl: options.executionWorkerUrl,
            timeoutMs: options.workerRequestTimeoutMs,
          }),
        eventPublisher: options.eventPublisher,
        jobQueue: options.jobQueue,
      });
    app.use(
      '/',
      createJobRouter({
        jobService,
        jwtSecret: options.jwtSecret,
        tokenRevocationStore: options.tokenRevocationStore,
        internalServiceToken: options.internalServiceToken,
      })
    );
  }
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
