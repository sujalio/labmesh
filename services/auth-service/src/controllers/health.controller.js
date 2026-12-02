import { checkDbReadiness } from '../db/connection.js';

/**
 * Liveness health probe controller.
 * Indicates whether the Node.js process is running and capable of processing HTTP requests.
 * Explicitly does NOT query or depend on MongoDB.
 *
 * @param {import('express').Request} _req
 * @param {import('express').Response} res
 */
export function getLiveness(_req, res) {
  res.status(200).json({
    status: 'ok',
    service: 'auth-service',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });
}

/**
 * Factory for readiness health probe controller.
 * Injects dependency check function for clean isolation and testing.
 *
 * @param {typeof checkDbReadiness} [checker=checkDbReadiness]
 * @param {number} [timeoutMs=2000]
 * @returns {import('express').RequestHandler}
 */
export function createReadinessController(
  checker = checkDbReadiness,
  timeoutMs = 2000,
  redisChecker
) {
  return async function getReadiness(_req, res) {
    const result = await checker(timeoutMs);
    const redis = redisChecker ? await redisChecker(timeoutMs) : null;

    if (result.ready && (!redis || redis.ready)) {
      return res.status(200).json({
        status: 'ok',
        service: 'auth-service',
        database: 'connected',
        ...(redis ? { redis: 'connected' } : {}),
        timestamp: new Date().toISOString(),
      });
    }

    return res.status(503).json({
      status: 'unavailable',
      service: 'auth-service',
      database: result.ready ? 'connected' : 'disconnected',
      ...(redis ? { redis: 'disconnected' } : {}),
      reason: result.reason || 'Database readiness check failed',
      timestamp: new Date().toISOString(),
    });
  };
}
