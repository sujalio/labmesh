import express from 'express';
import { runTask } from './executor.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));

app.get('/health/live', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'execution-worker',
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

app.get('/health/ready', (_req, res) => {
  res.status(200).json({ status: 'ok', service: 'execution-worker' });
});

app.post('/run', async (req, res) => {
  try {
    return res.status(200).json(await runTask(req.body));
  } catch (error) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: error.message });
  }
});

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid JSON payload' });
  return res.status(500).json({
    error: 'INTERNAL_SERVER_ERROR',
    message: 'An unexpected internal server error occurred',
  });
});

export default app;
