import { AppError } from '../utils/app-error.js';
import { VALID_DELIVERY_STATUSES } from '../constants/notification.js';
const fail = (m) => {
  throw new AppError('VALIDATION_ERROR', m, 400);
};
const obj = (x) =>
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
function payload(v) {
  if (!obj(v)) fail('payload must be a plain object');
  return v;
}
export function validateCreateNotificationInput(b) {
  if (!obj(b)) fail('body must be an object');
  const deliveryStatus = b.deliveryStatus ?? 'PENDING';
  if (!VALID_DELIVERY_STATUSES.includes(deliveryStatus)) fail('Invalid deliveryStatus');
  const channel = b.channel ?? 'WEBSOCKET';
  if (channel !== 'WEBSOCKET') fail('Invalid channel');
  return {
    userId: str(b.userId, 'userId', 128),
    eventId: str(b.eventId, 'eventId', 128),
    eventType: str(b.eventType, 'eventType', 100),
    channel,
    payload: b.payload === undefined ? {} : payload(b.payload),
    deliveryStatus,
  };
}
export function validateUpdateNotificationInput(b) {
  if (!obj(b) || !VALID_DELIVERY_STATUSES.includes(b.deliveryStatus))
    fail('deliveryStatus is required and must be valid');
  return { deliveryStatus: b.deliveryStatus };
}
export function validateListNotificationsQuery(q) {
  const limit = q.limit === undefined ? 50 : Number(q.limit),
    offset = q.offset === undefined ? 0 : Number(q.offset);
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isInteger(offset) ||
    offset < 0
  )
    fail('Invalid pagination');
  if (q.deliveryStatus !== undefined && !VALID_DELIVERY_STATUSES.includes(q.deliveryStatus))
    fail('Invalid deliveryStatus');
  const out = { limit, offset };
  for (const k of ['userId', 'eventType', 'deliveryStatus'])
    if (q[k] !== undefined) out[k] = str(q[k], k, 128);
  return out;
}
