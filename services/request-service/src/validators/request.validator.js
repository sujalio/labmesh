import {
  REQUEST_TYPES,
  VALID_REQUEST_STATUSES,
  VALID_REQUEST_TYPES,
} from '../constants/request.js';
import { AppError } from '../utils/app-error.js';

const isPlainObject = (value) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

function fail(field, message) {
  throw new AppError('VALIDATION_ERROR', 'Validation failed', 400, [{ field, message }]);
}

function validateRequestType(value) {
  if (typeof value !== 'string' || !VALID_REQUEST_TYPES.includes(value))
    fail('requestType', `Must be ${REQUEST_TYPES.RESERVATION} or ${REQUEST_TYPES.JOB}`);
  return value;
}

function validateCapabilities(values) {
  if (!Array.isArray(values) || values.length > 50)
    fail('requiredCapabilities', 'Must be an array of at most 50 strings');
  return [
    ...new Set(
      values.map((value) => {
        if (typeof value !== 'string' || !value.trim() || value.trim().length > 64)
          fail(
            'requiredCapabilities',
            'Each item must be a non-empty string of at most 64 characters'
          );
        return value.trim();
      })
    ),
  ];
}

function validateDate(value, field) {
  if (!(value instanceof Date) && typeof value !== 'string')
    fail(field, 'Must be a valid ISO date');
  if (
    typeof value === 'string' &&
    !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(value)
  )
    fail(field, 'Must be a valid ISO date');
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) fail(field, 'Must be a valid ISO date');
  return date;
}

function validateStatus(value) {
  if (typeof value !== 'string' || !VALID_REQUEST_STATUSES.includes(value))
    fail('status', 'Must be a valid request status');
  return value;
}

function validateNullableString(value, field, max) {
  if (value !== null && (typeof value !== 'string' || value.length > max))
    fail(field, `Must be a string of at most ${max} characters or null`);
  return value;
}

export function validateCreateRequestInput(body) {
  if (!isPlainObject(body)) fail('body', 'Must be a JSON object');
  const requestType = validateRequestType(body.requestType);
  const requiredCapabilities =
    body.requiredCapabilities === undefined ? [] : validateCapabilities(body.requiredCapabilities);
  const requestedStart = validateDate(body.requestedStart, 'requestedStart');
  const requestedEnd = validateDate(body.requestedEnd, 'requestedEnd');
  if (requestedEnd <= requestedStart) fail('requestedEnd', 'Must be after requestedStart');
  return { requestType, requiredCapabilities, requestedStart, requestedEnd };
}

export function validateScheduleRequestInput(body) {
  if (!isPlainObject(body)) fail('body', 'Must be a JSON object');
  if (
    typeof body.resourceId !== 'string' ||
    !body.resourceId.trim() ||
    body.resourceId.trim().length > 128
  )
    fail('resourceId', 'Must be a non-empty string of at most 128 characters');
  const startTime =
    body.startTime === undefined ? undefined : validateDate(body.startTime, 'startTime');
  const endTime = body.endTime === undefined ? undefined : validateDate(body.endTime, 'endTime');
  if (startTime && endTime && endTime <= startTime) fail('endTime', 'Must be after startTime');
  return { resourceId: body.resourceId.trim(), startTime, endTime };
}

export function validateUpdateRequestInput(body) {
  if (!isPlainObject(body)) fail('body', 'Must be a JSON object');
  const patch = {};
  if (Object.hasOwn(body, 'requiredCapabilities'))
    patch.requiredCapabilities = validateCapabilities(body.requiredCapabilities);
  if (Object.hasOwn(body, 'requestedStart'))
    patch.requestedStart = validateDate(body.requestedStart, 'requestedStart');
  if (Object.hasOwn(body, 'requestedEnd'))
    patch.requestedEnd = validateDate(body.requestedEnd, 'requestedEnd');
  if (Object.hasOwn(body, 'status')) patch.status = validateStatus(body.status);
  if (Object.hasOwn(body, 'rejectionReason'))
    patch.rejectionReason = validateNullableString(body.rejectionReason, 'rejectionReason', 500);
  if (Object.hasOwn(body, 'reservationId'))
    patch.reservationId = validateNullableString(body.reservationId, 'reservationId', 128);
  if (Object.keys(patch).length === 0) fail('body', 'At least one updatable field is required');
  if (patch.requestedStart && patch.requestedEnd && patch.requestedEnd <= patch.requestedStart)
    fail('requestedEnd', 'Must be after requestedStart');
  return patch;
}

function parseInteger(value, field, defaultValue, min, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return defaultValue;
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^\d+$/.test(String(value)))
    fail(field, `Must be an integer from ${min} to ${max}`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max)
    fail(field, `Must be an integer from ${min} to ${max}`);
  return parsed;
}

export function validateListRequestsQuery(query) {
  if (!isPlainObject(query)) fail('query', 'Must be an object');
  const status = query.status === undefined ? undefined : validateStatus(query.status);
  const requestType =
    query.requestType === undefined ? undefined : validateRequestType(query.requestType);
  let userId;
  if (query.userId !== undefined) {
    if (
      typeof query.userId !== 'string' ||
      !query.userId.trim() ||
      query.userId.trim().length > 128
    )
      fail('userId', 'Must be a non-empty string of at most 128 characters');
    userId = query.userId.trim();
  }
  return {
    status,
    requestType,
    userId,
    limit: parseInteger(query.limit, 'limit', 50, 1, 100),
    offset: parseInteger(query.offset, 'offset', 0, 0),
  };
}
