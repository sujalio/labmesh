import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      unique: true,
    },
    eventType: {
      type: String,
      required: true,
    },
    sourceService: {
      type: String,
      required: true,
    },
    actorId: {
      type: String,
      default: null,
    },
    entityType: {
      type: String,
      default: null,
    },
    entityId: {
      type: String,
      default: null,
    },
    occurredAt: {
      type: Date,
      required: true,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    collection: 'audit_logs',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

auditLogSchema.index({ eventType: 1, occurredAt: -1 });
auditLogSchema.index({ sourceService: 1, occurredAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, occurredAt: -1 });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
