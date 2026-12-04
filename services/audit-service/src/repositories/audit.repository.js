import mongoose from 'mongoose';
import { AuditLog } from '../models/audit-log.model.js';
const serialize = (d) =>
  d
    ? {
        id: String(d._id ?? d.id),
        eventId: d.eventId,
        eventType: d.eventType,
        sourceService: d.sourceService,
        actorId: d.actorId,
        entityType: d.entityType,
        entityId: d.entityId,
        occurredAt: d.occurredAt,
        payload: d.payload,
        createdAt: d.createdAt,
      }
    : null;
export function createAuditRepository(Model = AuditLog) {
  return {
    async create(d) {
      return serialize(await Model.create(d));
    },
    async findAll(f) {
      const q = {};
      for (const k of ['eventType', 'sourceService', 'actorId', 'entityType', 'entityId'])
        if (f[k] !== undefined) q[k] = f[k];
      const [rows, total] = await Promise.all([
        Model.find(q).sort({ occurredAt: -1, createdAt: -1 }).skip(f.offset).limit(f.limit),
        Model.countDocuments(q),
      ]);
      return { auditLogs: rows.map(serialize), total, limit: f.limit, offset: f.offset };
    },
    async findById(id) {
      return mongoose.isValidObjectId(id) ? serialize(await Model.findById(id)) : null;
    },
  };
}
