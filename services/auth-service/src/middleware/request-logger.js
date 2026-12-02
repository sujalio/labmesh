import pinoHttp from 'pino-http';
import { logger } from '../utils/logger.js';

/**
 * Express middleware for structured HTTP request logging.
 * Logs method, path, status, and duration in JSON format.
 * Sensitive headers and request data are omitted or redacted.
 */
export const requestLogger = pinoHttp({
  logger,
  redact: ['req.headers.authorization', 'req.headers.cookie'],
  autoLogging: {
    ignore: (req) => {
      // Avoid excessive log spam from high-frequency liveness probes in tests/monitoring if desired
      return req.url === '/health/live' && req.method === 'GET';
    },
  },
  customLogLevel: (_req, res, err) => {
    if (res.statusCode >= 500 || err) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  serializers: {
    req: (req) => ({
      id: req.id,
      method: req.method,
      url: req.url,
    }),
    res: (res) => ({
      statusCode: res.statusCode,
    }),
  },
});
