import express from 'express';
import { requestLogger } from './middleware/request-logger.js';
import { notFoundHandler, errorHandler } from './middleware/error-handler.js';
import { createHealthRouter } from './routes/health.routes.js';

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
  app.use(express.json());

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
    })
  );

  // Catch-all for undefined routes
  app.use(notFoundHandler);

  // Centralized error handler
  app.use(errorHandler);

  return app;
}
