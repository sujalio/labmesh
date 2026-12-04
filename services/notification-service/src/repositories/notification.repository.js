import mongoose from 'mongoose';
import { NotificationLog } from '../models/notification-log.model.js';
const serialize = (d) =>
  d
    ? {
        id: String(d._id ?? d.id),
        userId: d.userId,
        eventId: d.eventId,
        eventType: d.eventType,
        channel: d.channel,
        payload: d.payload,
        deliveryStatus: d.deliveryStatus,
        deliveredAt: d.deliveredAt,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
      }
    : null;
export function createNotificationRepository(Model = NotificationLog) {
  return {
    async create(data) {
      return serialize(await Model.create(data));
    },
    async findAll({ limit, offset, ...filters }) {
      const f = {};
      for (const k of ['userId', 'eventType', 'deliveryStatus'])
        if (filters[k] !== undefined) f[k] = filters[k];
      const [rows, total] = await Promise.all([
        Model.find(f).sort({ createdAt: -1 }).skip(offset).limit(limit),
        Model.countDocuments(f),
      ]);
      return { notifications: rows.map(serialize), total, limit, offset };
    },
    async findById(id) {
      return mongoose.isValidObjectId(id) ? serialize(await Model.findById(id)) : null;
    },
    async updateById(id, patch) {
      return mongoose.isValidObjectId(id)
        ? serialize(await Model.findByIdAndUpdate(id, patch, { new: true, runValidators: true }))
        : null;
    },
  };
}
