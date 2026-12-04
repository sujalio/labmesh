import { validateCreateAuditInput, validateListAuditQuery } from '../validators/audit.validator.js';
import { AppError } from '../utils/app-error.js';
const secret = new Set(['password', 'passwordHash', 'accessToken', 'refreshToken', 'token']);
function clean(x) {
  if (Array.isArray(x)) return x.map(clean);
  if (!x || typeof x !== 'object') return x;
  return Object.fromEntries(
    Object.entries(x)
      .filter(([k]) => !secret.has(k))
      .map(([k, v]) => [k, clean(v)])
  );
}
export function createAuditService({ auditRepository }) {
  return {
    async createAuditLog(raw) {
      const d = validateCreateAuditInput(raw);
      d.payload = clean(d.payload);
      try {
        return { auditLog: await auditRepository.create(d) };
      } catch (e) {
        if (e.code === 11000)
          throw new AppError('DUPLICATE_AUDIT_EVENT', 'Audit event already exists', 409);
        throw e;
      }
    },
    async listAuditLogs(q) {
      return auditRepository.findAll(validateListAuditQuery(q));
    },
    async getAuditLogById(id) {
      const auditLog = await auditRepository.findById(id);
      if (!auditLog) throw new AppError('AUDIT_LOG_NOT_FOUND', 'Audit log not found', 404);
      return { auditLog };
    },
    async handleDomainEvent(e, { topic } = {}) {
      if (!e?.eventId || !e?.eventType) return { skipped: true };
      const d = e.data || {},
        occurredAt = new Date(e.occurredAt || e.timestamp || Date.now());
      try {
        return await auditRepository.create({
          eventId: String(e.eventId),
          eventType: String(e.eventType),
          sourceService: e.source || topic || 'unknown',
          actorId: d.actorUserId || d.userId || null,
          entityType: d.entityType || (topic === 'user-events' ? 'user' : null),
          entityId: d.entityId || d.userId || null,
          occurredAt: Number.isNaN(occurredAt.getTime()) ? new Date() : occurredAt,
          payload: clean(d),
        });
      } catch (err) {
        if (err.code === 11000) return { duplicate: true };
        throw err;
      }
    },
  };
}
