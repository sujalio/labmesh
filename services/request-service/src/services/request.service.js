import { ROLES, REQUEST_STATUSES, TERMINAL_REQUEST_STATUSES } from '../constants/request.js';
import {
  validateCreateRequestInput,
  validateListRequestsQuery,
  validateUpdateRequestInput,
  validateScheduleRequestInput,
} from '../validators/request.validator.js';
import { AppError } from '../utils/app-error.js';

function notFound() {
  return new AppError('REQUEST_NOT_FOUND', 'Request not found', 404);
}

function forbidden() {
  return new AppError('FORBIDDEN', 'Insufficient permissions', 403);
}

export function createRequestService({ requestRepository, schedulerClient, eventPublisher }) {
  async function publish(eventType, data) {
    try {
      await eventPublisher?.publish(eventType, data);
    } catch {}
  }
  const eventData = (request, auth, extra = {}) => ({
    entityType: 'request',
    entityId: String(request.id),
    userId: String(request.userId),
    actorUserId: auth?.userId ? String(auth.userId) : null,
    ...extra,
  });
  return {
    async scheduleRequest(auth, id, rawBody, token) {
      if (auth.role !== ROLES.ADMIN) throw forbidden();
      if (!schedulerClient)
        throw new AppError(
          'SCHEDULER_UNAVAILABLE',
          'Failed to create reservation in scheduler-service',
          502
        );
      const input = validateScheduleRequestInput(rawBody);
      const existing = await requestRepository.findById(id);
      if (!existing) throw notFound();
      if (TERMINAL_REQUEST_STATUSES.includes(existing.status))
        throw new AppError('INVALID_STATUS_TRANSITION', 'Request cannot be scheduled', 409);
      const startTime = input.startTime ?? new Date(existing.requestedStart);
      const endTime = input.endTime ?? new Date(existing.requestedEnd);
      if (endTime <= startTime) throw new AppError('VALIDATION_ERROR', 'Validation failed', 400);
      const reservation = await schedulerClient.createReservation({
        token,
        payload: {
          requestId: existing.id,
          resourceId: input.resourceId,
          userId: existing.userId,
          startTime: startTime.toISOString(),
          endTime: endTime.toISOString(),
        },
      });
      const updated = await requestRepository.updateById(id, {
        status: REQUEST_STATUSES.SCHEDULED,
        reservationId: reservation.id,
      });
      if (!updated) throw notFound();
      await publish(
        'REQUEST_SCHEDULED',
        eventData(updated, auth, { reservationId: reservation.id })
      );
      return { request: updated, reservation };
    },
    async createRequest(auth, rawBody) {
      const input = validateCreateRequestInput(rawBody);
      const request = await requestRepository.create({
        ...input,
        userId: String(auth.userId),
        status: REQUEST_STATUSES.SUBMITTED,
        reservationId: null,
        rejectionReason: null,
      });
      await publish('REQUEST_SUBMITTED', eventData(request, auth));
      return { request };
    },
    async listRequests(auth, rawQuery) {
      const filter = validateListRequestsQuery(rawQuery);
      if (auth.role !== ROLES.ADMIN) filter.userId = String(auth.userId);
      return requestRepository.findAll(filter);
    },
    async getRequestById(auth, id) {
      const request = await requestRepository.findById(id);
      if (!request) throw notFound();
      if (auth.role !== ROLES.ADMIN && String(request.userId) !== String(auth.userId))
        throw forbidden();
      return { request };
    },
    async updateRequest(auth, id, rawBody) {
      const patch = validateUpdateRequestInput(rawBody);
      const existing = await requestRepository.findById(id);
      if (!existing) throw notFound();
      if (auth.role !== ROLES.ADMIN && String(existing.userId) !== String(auth.userId))
        throw forbidden();
      if (TERMINAL_REQUEST_STATUSES.includes(existing.status))
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          `Cannot modify a request in ${existing.status} status`,
          409
        );

      if (auth.role !== ROLES.ADMIN) {
        if (patch.status !== undefined) {
          if (patch.status !== REQUEST_STATUSES.CANCELLED) throw forbidden();
          if (Object.keys(patch).length !== 1) throw forbidden();
        } else if (
          existing.status !== REQUEST_STATUSES.SUBMITTED ||
          patch.rejectionReason !== undefined ||
          patch.reservationId !== undefined
        ) {
          throw forbidden();
        }
      } else if (patch.status === REQUEST_STATUSES.REJECTED) {
        const reason =
          patch.rejectionReason !== undefined ? patch.rejectionReason : existing.rejectionReason;
        if (typeof reason !== 'string' || !reason.trim())
          throw new AppError(
            'REJECTION_REASON_REQUIRED',
            'rejectionReason is required when rejecting a request',
            400
          );
      }

      const start = patch.requestedStart ?? new Date(existing.requestedStart);
      const end = patch.requestedEnd ?? new Date(existing.requestedEnd);
      if (end <= start)
        throw new AppError('VALIDATION_ERROR', 'Validation failed', 400, [
          { field: 'requestedEnd', message: 'Must be after requestedStart' },
        ]);

      const request = await requestRepository.updateById(id, patch);
      if (!request) throw notFound();
      if (
        patch.status === REQUEST_STATUSES.SCHEDULED &&
        existing.status !== REQUEST_STATUSES.SCHEDULED
      )
        await publish(
          'REQUEST_SCHEDULED',
          eventData(request, auth, { reservationId: request.reservationId })
        );
      else if (
        patch.status === REQUEST_STATUSES.REJECTED &&
        existing.status !== REQUEST_STATUSES.REJECTED
      )
        await publish(
          'REQUEST_REJECTED',
          eventData(request, auth, { rejectionReason: request.rejectionReason })
        );
      else if (
        patch.status === REQUEST_STATUSES.CANCELLED &&
        existing.status !== REQUEST_STATUSES.CANCELLED
      )
        await publish('REQUEST_CANCELLED', eventData(request, auth));
      return { request };
    },
    async deleteRequest(auth, id) {
      const existing = await requestRepository.findById(id);
      if (!existing) throw notFound();
      if (auth.role !== ROLES.ADMIN) {
        if (String(existing.userId) !== String(auth.userId)) throw forbidden();
        if (![REQUEST_STATUSES.SUBMITTED, REQUEST_STATUSES.CANCELLED].includes(existing.status))
          throw new AppError(
            'INVALID_DELETE_STATE',
            'Only SUBMITTED or CANCELLED requests can be deleted',
            409
          );
      }
      if (!(await requestRepository.deleteById(id))) throw notFound();
      return { deleted: true, id };
    },
  };
}
