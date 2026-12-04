import { AppError } from '../utils/app-error.js';
const fail = (m) => {
    throw new AppError('VALIDATION_ERROR', m, 400);
  },
  obj = (x) =>
    x &&
    typeof x === 'object' &&
    !Array.isArray(x) &&
    (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
function str(v, k, max, nullable = false) {
  if (nullable && v === null) return null;
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max)
    fail(`${k} must be a non-empty string of at most ${max} characters`);
  return v.trim();
}
export function validateCreateAuditInput(b) {
  if (!obj(b)) fail('body must be an object');
  const occurredAt = b.occurredAt === undefined ? new Date() : new Date(b.occurredAt);
  if (Number.isNaN(occurredAt.getTime())) fail('occurredAt must be a valid date');
  if (b.payload !== undefined && !obj(b.payload)) fail('payload must be an object');
  const out = {
    eventId: str(b.eventId, 'eventId', 128),
    eventType: str(b.eventType, 'eventType', 100),
    sourceService: str(b.sourceService, 'sourceService', 100),
    occurredAt,
    payload: b.payload || {},
  };
  for (const k of ['actorId', 'entityType', 'entityId'])
    if (b[k] !== undefined) out[k] = str(b[k], k, 128, true);
  return out;
}
export function validateListAuditQuery(q) {
  const out = {
    limit: q.limit === undefined ? 50 : Number(q.limit),
    offset: q.offset === undefined ? 0 : Number(q.offset),
  };
  if (
    !Number.isInteger(out.limit) ||
    out.limit < 1 ||
    out.limit > 100 ||
    !Number.isInteger(out.offset) ||
    out.offset < 0
  )
    fail('Invalid pagination');
  for (const k of ['eventType', 'sourceService', 'actorId', 'entityType', 'entityId'])
    if (q[k] !== undefined) out[k] = str(q[k], k, 128);
  return out;
}
