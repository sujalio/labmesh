import Redis from 'ioredis';
import { URL } from 'node:url';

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
  client.on('connect', () => console.info('[redis] connected', target));
  client.on('error', (error) => console.warn('[redis] error', target, error.name));
  client.on('close', () => console.info('[redis] closed', target));
  return {
    raw: client,
    async connectRedis() {
      if (client.status === 'wait') await client.connect();
    },
    async disconnectRedis() {
      if (client.status !== 'end') await client.quit();
    },
  };
}
