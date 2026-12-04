import {
  ROLES,
  RESERVATION_STATUSES,
  TERMINAL_RESERVATION_STATUSES,
} from '../constants/scheduler.js';
import {
  validateCreateReservationInput,
  validateUpdateReservationInput,
  validateListReservationsQuery,
} from '../validators/scheduler.validator.js';
import { AppError } from '../utils/app-error.js';

const notFound = () => new AppError('RESERVATION_NOT_FOUND', 'Reservation not found', 404);
const forbidden = () => new AppError('FORBIDDEN', 'Insufficient permissions', 403);
const conflict = () =>
  new AppError(
    'RESERVATION_CONFLICT',
    'Resource already has a conflicting reservation in the requested time window',
    409
  );
const transition = (status) =>
  new AppError('INVALID_STATUS_TRANSITION', `Cannot modify a reservation in ${status} status`, 409);

export function createSchedulerService({ reservationRepository, eventPublisher, resourceLock }) {
  const runWithLock = (resourceId, fn) =>
    resourceLock ? resourceLock.withResourceLock(resourceId, fn) : fn();
  async function publish(eventType, data) {
    try {
      await eventPublisher?.publish(eventType, data);
    } catch {}
  }
  return {
    async createReservation(rawBody, auth) {
      const data = validateCreateReservationInput(rawBody);
      return runWithLock(data.resourceId, async () => {
        if ((await reservationRepository.findConflicting(data)).length) throw conflict();
        try {
          const reservation = await reservationRepository.create({
            ...data,
            status: RESERVATION_STATUSES.CONFIRMED,
          });
          await publish('RESERVATION_CONFIRMED', {
            entityType: 'reservation',
            entityId: String(reservation.id),
            userId: String(reservation.userId),
            actorUserId: auth?.userId ? String(auth.userId) : null,
            requestId: String(reservation.requestId),
            resourceId: String(reservation.resourceId),
            startTime: reservation.startTime,
            endTime: reservation.endTime,
          });
          return { reservation };
        } catch (error) {
          if (error?.code === 11000)
            throw new AppError(
              'DUPLICATE_REQUEST_RESERVATION',
              'A reservation already exists for this requestId',
              409
            );
          throw error;
        }
      });
    },
    async listReservations(auth, rawQuery) {
      const filter = validateListReservationsQuery(rawQuery);
      if (auth.role !== ROLES.ADMIN) filter.userId = String(auth.userId);
      return reservationRepository.findAll(filter);
    },
    async getReservationById(auth, id) {
      const reservation = await reservationRepository.findById(id);
      if (!reservation) throw notFound();
      if (auth.role !== ROLES.ADMIN && String(reservation.userId) !== String(auth.userId))
        throw forbidden();
      return { reservation };
    },
    async updateReservation(auth, id, rawBody) {
      const patch = validateUpdateReservationInput(rawBody);
      const existing = await reservationRepository.findById(id);
      if (!existing) throw notFound();
      if (auth.role !== ROLES.ADMIN && String(existing.userId) !== String(auth.userId))
        throw forbidden();
      if (TERMINAL_RESERVATION_STATUSES.includes(existing.status))
        throw transition(existing.status);
      if (auth.role !== ROLES.ADMIN) {
        if (patch.status !== RESERVATION_STATUSES.CANCELLED || Object.keys(patch).length !== 1)
          throw forbidden();
      } else {
        const allowed =
          existing.status === RESERVATION_STATUSES.CONFIRMED
            ? [
                RESERVATION_STATUSES.CONFIRMED,
                RESERVATION_STATUSES.ACTIVE,
                RESERVATION_STATUSES.CANCELLED,
              ]
            : [
                RESERVATION_STATUSES.ACTIVE,
                RESERVATION_STATUSES.COMPLETED,
                RESERVATION_STATUSES.CANCELLED,
              ];
        if (patch.status !== undefined && !allowed.includes(patch.status))
          throw transition(existing.status);
        if (patch.startTime || patch.endTime) {
          if (existing.status !== RESERVATION_STATUSES.CONFIRMED) throw transition(existing.status);
          const startTime = patch.startTime ?? new Date(existing.startTime);
          const endTime = patch.endTime ?? new Date(existing.endTime);
          if (endTime <= startTime)
            throw new AppError('VALIDATION_ERROR', 'Validation failed', 400, [
              { field: 'endTime', message: 'Must be after startTime' },
            ]);
        }
      }
      const update = async () => {
        if (patch.startTime || patch.endTime) {
          const startTime = patch.startTime ?? new Date(existing.startTime);
          const endTime = patch.endTime ?? new Date(existing.endTime);
          if (
            (
              await reservationRepository.findConflicting({
                resourceId: existing.resourceId,
                startTime,
                endTime,
                excludeId: id,
              })
            ).length
          )
            throw conflict();
        }
        const reservation = await reservationRepository.updateById(id, patch);
        if (!reservation) throw notFound();
        if (
          patch.status === RESERVATION_STATUSES.CANCELLED &&
          existing.status !== RESERVATION_STATUSES.CANCELLED
        )
          await publish('RESERVATION_CANCELLED', {
            entityType: 'reservation',
            entityId: String(reservation.id),
            userId: String(reservation.userId),
            actorUserId: String(auth.userId),
            requestId: String(reservation.requestId),
            resourceId: String(reservation.resourceId),
          });
        else if (
          patch.status === RESERVATION_STATUSES.COMPLETED &&
          existing.status !== RESERVATION_STATUSES.COMPLETED
        )
          await publish('RESERVATION_COMPLETED', {
            entityType: 'reservation',
            entityId: String(reservation.id),
            userId: String(reservation.userId),
            actorUserId: String(auth.userId),
            requestId: String(reservation.requestId),
            resourceId: String(reservation.resourceId),
          });
        return { reservation };
      };
      return patch.startTime || patch.endTime ? runWithLock(existing.resourceId, update) : update();
    },
    async deleteReservation(auth, id) {
      if (auth.role !== ROLES.ADMIN) throw forbidden();
      if (!(await reservationRepository.deleteById(id))) throw notFound();
      return { deleted: true, id };
    },
  };
}
