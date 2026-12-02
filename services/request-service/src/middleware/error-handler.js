import { AppError } from '../utils/app-error.js';

export function notFoundHandler(_req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

export function errorHandler(err, _req, res, _next) {
  const parseError = err.type === 'entity.parse.failed';
  const tooLarge = err.type === 'entity.too.large';
  const appError = err instanceof AppError;
  const statusCode = parseError ? 400 : tooLarge ? 413 : appError ? err.statusCode : 500;
  const safeAppError = appError && statusCode < 500;
  const code = parseError
    ? 'INVALID_JSON'
    : tooLarge
      ? 'PAYLOAD_TOO_LARGE'
      : safeAppError
        ? err.code
        : 'INTERNAL_SERVER_ERROR';
  const message = parseError
    ? 'Invalid JSON'
    : tooLarge
      ? 'Payload too large'
      : safeAppError
        ? err.message
        : 'An unexpected internal server error occurred';
  res.status(statusCode).json({
    error: {
      code,
      message,
      ...(safeAppError && err.details !== undefined ? { details: err.details } : {}),
    },
  });
}
