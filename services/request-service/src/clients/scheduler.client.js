import { AppError } from '../utils/app-error.js';

export function createSchedulerClient({
  baseUrl = 'http://scheduler-service:3003',
  timeoutMs = 5000,
  fetchImpl = globalThis.fetch,
} = {}) {
  return {
    async createReservation({ token, payload }) {
      try {
        const response = await fetchImpl(`${baseUrl}/reservations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(payload),
          signal: globalThis.AbortSignal.timeout(timeoutMs),
        });
        const json = await response.json();
        if (response.status === 201 || response.status === 200)
          return json.data?.reservation || json.reservation;
        const error = json.error;
        if (response.status === 409)
          throw new AppError(
            typeof error === 'string' ? error : error?.code || 'RESERVATION_CONFLICT',
            json.message || error?.message || 'Reservation conflict',
            409
          );
        if (response.status === 400)
          throw new AppError(
            typeof error === 'string' ? error : error?.code || 'VALIDATION_ERROR',
            json.message || error?.message || 'Invalid reservation payload',
            400
          );
      } catch (error) {
        if (error instanceof AppError) throw error;
      }
      throw new AppError(
        'SCHEDULER_UNAVAILABLE',
        'Failed to create reservation in scheduler-service',
        502
      );
    },
  };
}
