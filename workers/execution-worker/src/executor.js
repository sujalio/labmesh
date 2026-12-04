const plain = (value) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
export function executeTask(body) {
  if (!plain(body)) throw new Error('Body must be a JSON object');
  if (typeof body.jobType !== 'string' || !body.jobType.trim() || body.jobType.trim().length > 100)
    throw new Error('jobType must be a non-empty string of at most 100 characters');
  for (const field of ['jobId', 'attemptId'])
    if (body[field] != null && (typeof body[field] !== 'string' || body[field].length > 128))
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
export async function runTask(body) {
  const task = executeTask(body);
  await new Promise((resolve) => setTimeout(resolve, task.durationMs));
  const common = {
    jobId: task.jobId,
    attemptId: task.attemptId,
    jobType: task.jobType,
    durationMs: task.durationMs,
    executedAt: new Date().toISOString(),
  };
  if (task.simulateFailure) return { status: 'FAILED', ...common, error: 'Simulated task failure' };
  return {
    status: 'SUCCEEDED',
    ...common,
    output: { acceptedKeys: Object.keys(task.parameters), summary: `Executed ${task.jobType}` },
  };
}
