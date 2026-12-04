import { AppError } from '../utils/app-error.js';

export function createWorkerClient({
  baseUrl = 'http://execution-worker:3100',
  timeoutMs = 5000,
  fetchImpl = globalThis.fetch,
} = {}) {
  return {
    async runTask({ payload }) {
      try {
        const response = await fetchImpl(`${baseUrl}/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: globalThis.AbortSignal.timeout(timeoutMs),
        });
        const json = await response.json();
        if (response.status === 200) return json;
        if (response.status === 400)
          throw new AppError(
            'WORKER_VALIDATION_ERROR',
            json.message || 'Invalid worker payload',
            400
          );
      } catch (error) {
        if (error instanceof AppError) throw error;
      }
      throw new AppError('WORKER_UNAVAILABLE', 'Execution worker failed to run task', 502);
    },
  };
}
