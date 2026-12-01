export function getLiveness(_req, res) {
  res.status(200).json({
    status: 'ok',
    service: 'notification-service',
    uptimeSeconds: Math.floor(process.uptime()),
  });
}

// Phase 3 will include the service database connection in this readiness check.
export function getReadiness(_req, res) {
  res.status(200).json({ status: 'ok', service: 'notification-service' });
}
