export const ROLES = Object.freeze({ USER: 'user', ADMIN: 'admin' });
export const NOTIFICATION_CHANNELS = Object.freeze({ WEBSOCKET: 'WEBSOCKET' });
export const DELIVERY_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  DELIVERED: 'DELIVERED',
  FAILED: 'FAILED',
});
export const VALID_DELIVERY_STATUSES = Object.values(DELIVERY_STATUSES);
