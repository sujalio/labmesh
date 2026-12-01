import mongoose from 'mongoose';

const notificationLogSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
    },
    eventId: {
      type: String,
      required: true,
    },
    eventType: {
      type: String,
      required: true,
    },
    channel: {
      type: String,
      enum: ['WEBSOCKET'],
      default: 'WEBSOCKET',
      required: true,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    deliveryStatus: {
      type: String,
      enum: ['PENDING', 'DELIVERED', 'FAILED'],
      default: 'PENDING',
      required: true,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'notification_logs',
    timestamps: true,
  }
);

notificationLogSchema.index({ eventId: 1, userId: 1 }, { unique: true });
notificationLogSchema.index({ userId: 1, createdAt: -1 });
notificationLogSchema.index({ deliveryStatus: 1 });

export const NotificationLog = mongoose.model('NotificationLog', notificationLogSchema);
