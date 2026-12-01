import express from 'express';

const app = express();
app.disable('x-powered-by');

app.get('/health/live', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'execution-worker',
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

// Phase 3 will add the service's database connection to readiness.
app.get('/health/ready', (_req, res) => {
  res.status(200).json({ status: 'ok', service: 'execution-worker' });
});

export default app;
