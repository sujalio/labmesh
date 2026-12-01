import pino from 'pino';

/**
 * Shared structured JSON logger for Auth Service.
 * Formats timestamps as ISO strings and sets service identifier.
 * Automatically redacts sensitive fields.
 */
export const logger = pino({
  name: 'auth-service',
  base: {
    service: 'auth-service',
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'token',
      'secret',
      'credential',
      'credentials',
    ],
    censor: '***',
  },
});
