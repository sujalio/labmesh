import {
  validateCreateNotificationInput,
  validateUpdateNotificationInput,
  validateListNotificationsQuery,
} from '../validators/notification.validator.js';
import { AppError } from '../utils/app-error.js';
const sensitive = new Set(['password', 'passwordHash', 'accessToken', 'refreshToken', 'token']);
function clean(x) {
  if (Array.isArray(x)) return x.map(clean);
  if (!x || typeof x !== 'object') return x;
  return Object.fromEntries(
    Object.entries(x)
      .filter(([k]) => !sensitive.has(k))
      .map(([k, v]) => [k, clean(v)])
  );
}
export function createNotificationService({ notificationRepository, realtimeHub }) {
  async function deliverIfConnected(created) {
    if (created.deliveryStatus !== 'PENDING' || !realtimeHub) return created;
    let delivered = false;
    try {
      delivered = realtimeHub.pushToUser(String(created.userId), {
        type: 'notification',
        data: created,
      });
    } catch {}
    if (!delivered) return created;
    try {
      return (
        (await notificationRepository.updateById(created.id, {
          deliveryStatus: 'DELIVERED',
          deliveredAt: new Date(),
        })) || created
      );
    } catch {
      return created;
    }
  }
  return {
    async createNotification(raw) {
      const d = validateCreateNotificationInput(raw);
      try {
        const created = await notificationRepository.create({
          ...d,
          deliveredAt: d.deliveryStatus === 'DELIVERED' ? new Date() : null,
        });
        return { notification: await deliverIfConnected(created) };
      } catch (e) {
        if (e.code === 11000)
          throw new AppError('DUPLICATE_NOTIFICATION', 'Notification already exists', 409);
        throw e;
      }
    },
    async listNotifications(auth, q) {
      const f = validateListNotificationsQuery(q);
      if (auth.role !== 'admin') f.userId = String(auth.userId);
      return notificationRepository.findAll(f);
    },
    async getNotificationById(auth, id) {
      const notification = await notificationRepository.findById(id);
      if (!notification)
        throw new AppError('NOTIFICATION_NOT_FOUND', 'Notification not found', 404);
      if (auth.role !== 'admin' && String(notification.userId) !== String(auth.userId))
        throw new AppError('FORBIDDEN', 'Insufficient permissions', 403);
      return { notification };
    },
    async updateNotification(auth, id, raw) {
      const patch = validateUpdateNotificationInput(raw);
      const old = await notificationRepository.findById(id);
      if (!old) throw new AppError('NOTIFICATION_NOT_FOUND', 'Notification not found', 404);
      if (auth.role !== 'admin' && String(old.userId) !== String(auth.userId))
        throw new AppError('FORBIDDEN', 'Insufficient permissions', 403);
      if (auth.role !== 'admin' && patch.deliveryStatus !== 'DELIVERED')
        throw new AppError('FORBIDDEN', 'Users may only mark notifications delivered', 403);
      if (patch.deliveryStatus === 'DELIVERED' && old.deliveryStatus !== 'DELIVERED')
        patch.deliveredAt = new Date();
      const notification = await notificationRepository.updateById(id, patch);
      return { notification };
    },
    async handleDomainEvent(event) {
      const eventId = event?.eventId,
        userId = event?.data?.userId || event?.userId,
        eventType = event?.eventType;
      if (!eventId || !userId || !eventType) return { skipped: true };
      try {
        const created = await notificationRepository.create({
          userId: String(userId),
          eventId: String(eventId),
          eventType: String(eventType),
          channel: 'WEBSOCKET',
          payload: clean(event?.data || {}),
          deliveryStatus: 'PENDING',
          deliveredAt: null,
        });
        return { notification: await deliverIfConnected(created) };
      } catch (e) {
        if (e.code === 11000) return { duplicate: true };
        throw e;
      }
    },
  };
}
