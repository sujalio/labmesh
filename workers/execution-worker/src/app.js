import express from 'express';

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

const plain = (value) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
function validate(body) {
  if (!plain(body)) throw new Error('Body must be a JSON object');
  if (typeof body.jobType !== 'string' || !body.jobType.trim() || body.jobType.trim().length > 100)
    throw new Error('jobType must be a non-empty string of at most 100 characters');
  for (const field of ['jobId', 'attemptId'])
    if (
      body[field] !== undefined &&
      body[field] !== null &&
      (typeof body[field] !== 'string' || body[field].length > 128)
    )
      throw new Error(`${field} must be a string of at most 128 characters or null`);
  if (body.parameters !== undefined && !plain(body.parameters))
    throw new Error('parameters must be a plain object');
  if (body.simulateFailure !== undefined && typeof body.simulateFailure !== 'boolean')
    throw new Error('simulateFailure must be a boolean');
  if (
    body.durationMs !== undefined &&
    (typeof body.durationMs !== 'number' || !Number.isFinite(body.durationMs))
  )
    throw new Error('durationMs must be a finite number');
  return {
    jobId: body.jobId ?? null,
    attemptId: body.attemptId ?? null,
    jobType: body.jobType.trim(),
    parameters: body.parameters ?? {},
    simulateFailure: body.simulateFailure ?? false,
    durationMs: Math.min(500, Math.max(0, body.durationMs ?? 10)),
  };
}

app.post('/run', async (req, res) => {
  let task;
  try {
    task = validate(req.body);
  } catch (error) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: error.message });
  }
  await new Promise((resolve) => {
    setTimeout(resolve, task.durationMs).unref();
  });
  const common = {
    jobId: task.jobId,
    attemptId: task.attemptId,
    jobType: task.jobType,
    durationMs: task.durationMs,
    executedAt: new Date().toISOString(),
  };
  if (task.simulateFailure)
    return res.status(200).json({ status: 'FAILED', ...common, error: 'Simulated task failure' });
  return res.status(200).json({
    status: 'SUCCEEDED',
    ...common,
    output: { acceptedKeys: Object.keys(task.parameters), summary: `Executed ${task.jobType}` },
  });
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
