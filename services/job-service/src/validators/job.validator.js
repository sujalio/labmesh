import { VALID_JOB_STATUSES } from '../constants/job.js';
import { AppError } from '../utils/app-error.js';
const plain = (v) =>
  v !== null &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
function fail(field, message) {
  throw new AppError('VALIDATION_ERROR', 'Validation failed', 400, [{ field, message }]);
}
function text(v, field, max) {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max)
    fail(field, `Must be a non-empty string of at most ${max} characters`);
  return v.trim();
}
function params(v) {
  if (!plain(v)) fail('parameters', 'Must be a plain object');
  return v;
}
function retrySafe(v) {
  if (typeof v !== 'boolean') fail('retrySafe', 'Must be a boolean');
  return v;
}
function status(v) {
  if (typeof v !== 'string' || !VALID_JOB_STATUSES.includes(v))
    fail('status', 'Must be a valid job status');
  return v;
}
function integer(v, field, fallback, min, max = Number.MAX_SAFE_INTEGER) {
  if (v === undefined) return fallback;
  if ((typeof v !== 'string' && typeof v !== 'number') || !/^\d+$/.test(String(v)))
    fail(field, `Must be an integer from ${min} to ${max}`);
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < min || n > max)
    fail(field, `Must be an integer from ${min} to ${max}`);
  return n;
}
export function validateCreateJobInput(body) {
  if (!plain(body)) fail('body', 'Must be a JSON object');
  return {
    reservationId: text(body.reservationId, 'reservationId', 128),
    jobType: text(body.jobType, 'jobType', 100),
    parameters: body.parameters === undefined ? {} : params(body.parameters),
    retrySafe: body.retrySafe === undefined ? false : retrySafe(body.retrySafe),
  };
}
export function validateDispatchJobInput(body) {
  if (body === undefined || body === null) return { durationMs: undefined, simulateFailure: false };
  if (!plain(body)) fail('body', 'Must be a JSON object');
  if (
    body.durationMs !== undefined &&
    (typeof body.durationMs !== 'number' || !Number.isFinite(body.durationMs))
  )
    fail('durationMs', 'Must be a finite number');
  if (body.simulateFailure !== undefined && typeof body.simulateFailure !== 'boolean')
    fail('simulateFailure', 'Must be a boolean');
  return { durationMs: body.durationMs, simulateFailure: body.simulateFailure ?? false };
}
export function validateUpdateJobInput(body) {
  if (!plain(body)) fail('body', 'Must be a JSON object');
  const patch = {};
  if (Object.hasOwn(body, 'parameters')) patch.parameters = params(body.parameters);
  if (Object.hasOwn(body, 'retrySafe')) patch.retrySafe = retrySafe(body.retrySafe);
  if (Object.hasOwn(body, 'status')) patch.status = status(body.status);
  if (Object.hasOwn(body, 'currentAttemptId'))
    patch.currentAttemptId =
      body.currentAttemptId === null ? null : text(body.currentAttemptId, 'currentAttemptId', 128);
  if (!Object.keys(patch).length) fail('body', 'At least one updatable field is required');
  return patch;
}
export function validateListJobsQuery(query) {
  if (!plain(query)) fail('query', 'Must be an object');
  return {
    status: query.status === undefined ? undefined : status(query.status),
    userId: query.userId === undefined ? undefined : text(query.userId, 'userId', 128),
    reservationId:
      query.reservationId === undefined
        ? undefined
        : text(query.reservationId, 'reservationId', 128),
    limit: integer(query.limit, 'limit', 50, 1, 100),
    offset: integer(query.offset, 'offset', 0, 0),
  };
}
