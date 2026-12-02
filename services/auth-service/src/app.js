import express from 'express';
import { requestLogger } from './middleware/request-logger.js';
import { notFoundHandler, errorHandler } from './middleware/error-handler.js';
import { createHealthRouter } from './routes/health.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createUserRepository } from './repositories/user.repository.js';
import { createAuthService } from './services/auth.service.js';

/**
 * Express application factory.
 * Separates application creation and route mounting from server startup.
 *
 * @param {object} [options]
 * @param {Function} [options.dbChecker] - Custom database readiness checker for testing
 * @param {number} [options.readinessTimeoutMs] - Readiness timeout in milliseconds
 * @param {boolean} [options.enableLogging=true] - Whether to attach HTTP request logger
 * @returns {import('express').Application}
 */
export function createApp(options = {}) {
  const app = express();

  // Basic security and parsing middleware
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  // Structured HTTP request logging
  if (options.enableLogging !== false) {
    app.use(requestLogger);
  }

  // Health and readiness routes
  app.use(
    '/health',
    createHealthRouter({
      dbChecker: options.dbChecker,
      readinessTimeoutMs: options.readinessTimeoutMs,
      redisChecker: options.redisChecker,
    })
  );

  if (options.authService || options.jwtSecret) {
    const authService =
      options.authService ||
      createAuthService({
        userRepository: options.userRepository || createUserRepository(),
        jwtSecret: options.jwtSecret,
        jwtExpiresIn: options.jwtExpiresIn || '15m',
        jwtRefreshSecret: options.jwtRefreshSecret,
        jwtRefreshExpiresIn: options.jwtRefreshExpiresIn || '7d',
        tokenRepository: options.tokenRepository,
        eventPublisher: options.eventPublisher,
      });
    app.use(
      '/',
      createAuthRouter({
        authService,
        jwtSecret: options.jwtSecret,
        tokenRepository: options.tokenRepository,
      })
    );
  }

  // Catch-all for undefined routes
  app.use(notFoundHandler);

  // Centralized error handler
  app.use(errorHandler);

  return app;
}
