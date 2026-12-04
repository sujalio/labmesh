import express from 'express';
import { createHealthRouter } from './routes/health.routes.js';
import { createSchedulerRouter } from './routes/scheduler.routes.js';
import { createReservationRepository } from './repositories/reservation.repository.js';
import { createSchedulerService } from './services/scheduler.service.js';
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
  if (options.schedulerService || options.jwtSecret) {
    const schedulerService =
      options.schedulerService ||
      createSchedulerService({
        reservationRepository: options.reservationRepository || createReservationRepository(),
        eventPublisher: options.eventPublisher,
        resourceLock: options.resourceLock,
      });
    app.use(
      '/',
      createSchedulerRouter({
        schedulerService,
        jwtSecret: options.jwtSecret,
        tokenRevocationStore: options.tokenRevocationStore,
      })
    );
  }
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
