import Redis from 'ioredis';
import { URL } from 'node:url';
import { logger } from '../utils/logger.js';

export function maskRedisUrl(value) {
  try {
    const url = new URL(value);
    if (url.password) url.password = '***';
    if (url.username) url.username = '***';
    return url.toString();
  } catch {
    return 'redis://***';
  }
}
export function createRedisClient(redisUrl) {
  const target = maskRedisUrl(redisUrl);
  const client = new Redis(redisUrl, {
    lazyConnect: true,
    connectTimeout: 5000,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  client.on('connect', () => logger.info({ event: 'redis_connected', target }));
  client.on('error', (error) =>
    logger.warn({ event: 'redis_error', target, errName: error.name }, 'Redis client error')
  );
  client.on('close', () => logger.info({ event: 'redis_closed', target }));
  return {
    raw: client,
    async connectRedis() {
      if (client.status === 'wait') await client.connect();
    },
    async disconnectRedis() {
      if (client.status !== 'end') await client.quit();
    },
    async checkRedisReadiness(timeoutMs = 1000) {
      let timer;
      try {
        return await Promise.race([
          client.ping().then(() => ({ ready: true })),
          new Promise((resolve) => {
            timer = setTimeout(() => resolve({ ready: false }), timeoutMs);
          }),
        ]);
      } catch {
        return { ready: false };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
