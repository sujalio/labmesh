import { checkDbReadiness } from '../db/connection.js';

export function getLiveness(_req, res) {
  res.status(200).json({
    status: 'ok',
    service: 'notification-service',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });
}

export function createReadinessController(checker = checkDbReadiness, timeoutMs = 2000) {
  return async function getReadiness(_req, res) {
    const result = await checker(timeoutMs);

    if (result.ready) {
      return res.status(200).json({
        status: 'ok',
        service: 'notification-service',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    }

    return res.status(503).json({
      status: 'unavailable',
      service: 'notification-service',
      database: 'disconnected',
      reason: result.reason || 'Database readiness check failed',
      timestamp: new Date().toISOString(),
    });
  };
}
