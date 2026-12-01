import { logger } from '../utils/logger.js';

/**
 * 404 Not Found handler for undefined routes.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl || req.url} not found`,
    },
  });
}

/**
 * Centralized error-handling middleware.
 * Formats errors into consistent JSON responses.
 * Never exposes stack traces, credentials, or internal configuration to the client.
 *
 * @param {Error & { statusCode?: number; code?: string }} err
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} _next
 */
export function errorHandler(err, req, res, _next) {
  const statusCode = err.statusCode || 500;
  const isServerFault = statusCode >= 500;

  logger.error(
    {
      event: 'http_error',
      path: req.originalUrl || req.url,
      method: req.method,
      statusCode,
      errName: err.name,
      errMsg: err.message,
      // Stack trace logged internally only
      stack: isServerFault ? err.stack : undefined,
    },
    'Handled HTTP error response'
  );

  const clientMessage = isServerFault
    ? 'An unexpected internal server error occurred'
    : err.message || 'Request failed';

  const errorCode = err.code || (isServerFault ? 'INTERNAL_SERVER_ERROR' : 'BAD_REQUEST');

  res.status(statusCode).json({
    error: {
      code: errorCode,
      message: clientMessage,
    },
  });
}
