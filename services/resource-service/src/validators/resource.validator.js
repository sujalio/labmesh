import { ADMIN_STATUSES, VALID_ADMIN_STATUSES } from '../constants/resource.js';
import { AppError } from '../utils/app-error.js';

const isPlainObject = (value) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

function fail(field, message) {
  throw new AppError('VALIDATION_ERROR', 'Validation failed', 400, [{ field, message }]);
}

function validateName(name) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120)
    fail('name', 'Must be a non-empty string of at most 120 characters');
  return name.trim();
}

function validateCapabilities(capabilities) {
  if (!Array.isArray(capabilities) || capabilities.length > 50)
    fail('capabilities', 'Must be an array of at most 50 strings');
  const normalized = capabilities.map((value) => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 64)
      fail('capabilities', 'Each capability must be a non-empty string of at most 64 characters');
    return value.trim();
  });
  return [...new Set(normalized)];
}

function validateAdminStatus(status) {
  if (!VALID_ADMIN_STATUSES.includes(status)) fail('adminStatus', 'Must be enabled or disabled');
  return status;
}

function validateMetadata(metadata) {
  if (!isPlainObject(metadata)) fail('metadata', 'Must be a plain object');
  return metadata;
}

export function validateCreateResourceInput(body) {
  if (!isPlainObject(body)) fail('body', 'Must be a JSON object');
  return {
    name: validateName(body.name),
    capabilities: body.capabilities === undefined ? [] : validateCapabilities(body.capabilities),
    adminStatus:
      body.adminStatus === undefined
        ? ADMIN_STATUSES.ENABLED
        : validateAdminStatus(body.adminStatus),
    metadata: body.metadata === undefined ? {} : validateMetadata(body.metadata),
  };
}

export function validateUpdateResourceInput(body) {
  if (!isPlainObject(body)) fail('body', 'Must be a JSON object');
  const patch = {};
  if (Object.hasOwn(body, 'name')) patch.name = validateName(body.name);
  if (Object.hasOwn(body, 'capabilities'))
    patch.capabilities = validateCapabilities(body.capabilities);
  if (Object.hasOwn(body, 'adminStatus')) patch.adminStatus = validateAdminStatus(body.adminStatus);
  if (Object.hasOwn(body, 'metadata')) patch.metadata = validateMetadata(body.metadata);
  if (Object.keys(patch).length === 0) fail('body', 'At least one updatable field is required');
  return patch;
}

function parseInteger(value, field, defaultValue, min, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return defaultValue;
  if (typeof value !== 'string' || !/^\d+$/.test(value))
    fail(field, `Must be an integer from ${min} to ${max}`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max)
    fail(field, `Must be an integer from ${min} to ${max}`);
  return parsed;
}

export function validateListResourcesQuery(query) {
  if (!isPlainObject(query)) fail('query', 'Must be an object');
  const adminStatus =
    query.adminStatus === undefined ? undefined : validateAdminStatus(query.adminStatus);
  let capability;
  if (query.capability !== undefined) {
    if (
      typeof query.capability !== 'string' ||
      !query.capability.trim() ||
      query.capability.trim().length > 64
    )
      fail('capability', 'Must be a non-empty string of at most 64 characters');
    capability = query.capability.trim();
  }
  return {
    adminStatus,
    capability,
    limit: parseInteger(query.limit, 'limit', 50, 1, 100),
    offset: parseInteger(query.offset, 'offset', 0, 0),
  };
}
