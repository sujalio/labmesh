import { VALID_RESERVATION_STATUSES } from '../constants/scheduler.js';
import { AppError } from '../utils/app-error.js';

const plain = (v) =>
  v !== null &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
function fail(field, message) {
  throw new AppError('VALIDATION_ERROR', 'Validation failed', 400, [{ field, message }]);
}
function identifier(v, field) {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > 128)
    fail(field, 'Must be a non-empty string of at most 128 characters');
  return v.trim();
}
function date(v, field) {
  if (
    !(v instanceof Date) &&
    (typeof v !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(v))
  )
    fail(field, 'Must be a valid ISO date');
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) fail(field, 'Must be a valid ISO date');
  return d;
}
function status(v) {
  if (typeof v !== 'string' || !VALID_RESERVATION_STATUSES.includes(v))
    fail('status', 'Must be a valid reservation status');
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
export function validateCreateReservationInput(body) {
  if (!plain(body)) fail('body', 'Must be a JSON object');
  const requestId = identifier(body.requestId, 'requestId');
  const resourceId = identifier(body.resourceId, 'resourceId');
  const userId = identifier(body.userId, 'userId');
  const startTime = date(body.startTime, 'startTime');
  const endTime = date(body.endTime, 'endTime');
  if (endTime <= startTime) fail('endTime', 'Must be after startTime');
  return { requestId, resourceId, userId, startTime, endTime };
}
export function validateUpdateReservationInput(body) {
  if (!plain(body)) fail('body', 'Must be a JSON object');
  const patch = {};
  if (Object.hasOwn(body, 'startTime')) patch.startTime = date(body.startTime, 'startTime');
  if (Object.hasOwn(body, 'endTime')) patch.endTime = date(body.endTime, 'endTime');
  if (Object.hasOwn(body, 'status')) patch.status = status(body.status);
  if (!Object.keys(patch).length) fail('body', 'At least one updatable field is required');
  if (patch.startTime && patch.endTime && patch.endTime <= patch.startTime)
    fail('endTime', 'Must be after startTime');
  return patch;
}
export function validateListReservationsQuery(query) {
  if (!plain(query)) fail('query', 'Must be an object');
  return {
    status: query.status === undefined ? undefined : status(query.status),
    resourceId:
      query.resourceId === undefined ? undefined : identifier(query.resourceId, 'resourceId'),
    requestId: query.requestId === undefined ? undefined : identifier(query.requestId, 'requestId'),
    userId: query.userId === undefined ? undefined : identifier(query.userId, 'userId'),
    limit: integer(query.limit, 'limit', 50, 1, 100),
    offset: integer(query.offset, 'offset', 0, 0),
  };
}
