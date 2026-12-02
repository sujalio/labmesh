import { logger } from '../utils/logger.js';
import { AppError } from '../utils/app-error.js';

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
  const parseError = err.type === 'entity.parse.failed';
  const tooLarge = err.type === 'entity.too.large';
  const statusCode = parseError ? 400 : tooLarge ? 413 : err.statusCode || 500;
  const isServerFault = statusCode >= 500;

  logger.error(
    {
      event: 'http_error',
      path: req.originalUrl || req.url,
      method: req.method,
      statusCode,
      errName: err.name,
      errCode: parseError ? 'INVALID_JSON' : tooLarge ? 'PAYLOAD_TOO_LARGE' : err.code,
    },
    'Handled HTTP error response'
  );

  const clientMessage = parseError
    ? 'Invalid JSON'
    : tooLarge
      ? 'Payload too large'
      : isServerFault
        ? 'An unexpected internal server error occurred'
        : err.message || 'Request failed';

  const errorCode = parseError
    ? 'INVALID_JSON'
    : tooLarge
      ? 'PAYLOAD_TOO_LARGE'
      : isServerFault
        ? 'INTERNAL_SERVER_ERROR'
        : err.code || 'BAD_REQUEST';

  res.status(statusCode).json({
    error: {
      code: errorCode,
      message: clientMessage,
      ...(err instanceof AppError && err.details && !isServerFault ? { details: err.details } : {}),
    },
  });
}
