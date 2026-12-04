import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/app-error.js';

const RELEASE_SCRIPT =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

export function createResourceLock(
  redisClient,
  { ttlMs = 5000, retryCount = 5, retryDelayMs = 50, logger = console } = {}
) {
  const client = redisClient.raw || redisClient;
  return {
    async withResourceLock(resourceId, fn) {
      const key = `scheduler:lock:resource:${resourceId}`;
      const token = randomUUID();
      let acquired = false;
      try {
        for (let attempt = 0; attempt <= retryCount; attempt += 1) {
          const result = await client.set(key, token, 'PX', ttlMs, 'NX');
          if (result === 'OK') {
            acquired = true;
            break;
          }
          if (attempt < retryCount)
            await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        }
      } catch {
        throw new AppError(
          'LOCK_STORE_UNAVAILABLE',
          'Scheduling lock store is temporarily unavailable',
          503
        );
      }
      if (!acquired)
        throw new AppError(
          'RESOURCE_LOCK_CONFLICT',
          'Resource is currently being scheduled; please retry',
          409
        );
      try {
        return await fn();
      } finally {
        try {
          await client.eval(RELEASE_SCRIPT, 1, key, token);
        } catch (error) {
          logger.warn?.('[scheduler-service] Resource lock release failed:', error.name);
        }
      }
    },
  };
}
