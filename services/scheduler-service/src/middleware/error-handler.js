import { AppError } from '../utils/app-error.js';

export function notFoundHandler(_req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

export function errorHandler(err, _req, res, _next) {
  const parseError = err.type === 'entity.parse.failed';
  const tooLarge = err.type === 'entity.too.large';
  const appError = err instanceof AppError;
  const statusCode = parseError ? 400 : tooLarge ? 413 : appError ? err.statusCode : 500;
  const safe = appError && statusCode < 500;
  res.status(statusCode).json({
    error: {
      code: parseError
        ? 'INVALID_JSON'
        : tooLarge
          ? 'PAYLOAD_TOO_LARGE'
          : safe
            ? err.code
            : 'INTERNAL_SERVER_ERROR',
      message: parseError
        ? 'Invalid JSON'
        : tooLarge
          ? 'Payload too large'
          : safe
            ? err.message
            : 'An unexpected internal server error occurred',
      ...(safe && err.details !== undefined ? { details: err.details } : {}),
    },
  });
}
