import { AppError } from '../utils/app-error.js';
const unavailable = () =>
  new AppError(
    'AUTH_STORE_UNAVAILABLE',
    'Authentication session store is temporarily unavailable',
    503
  );
export function createTokenRepository(redisClient) {
  const client = redisClient.raw || redisClient;
  async function safe(fn) {
    try {
      return await fn();
    } catch {
      throw unavailable();
    }
  }
  return {
    saveRefreshToken: ({ jti, userId, ttlSeconds }) =>
      safe(() => client.set(`auth:refresh:${jti}`, String(userId), 'EX', ttlSeconds)),
    consumeRefreshToken: (jti) => safe(() => client.getdel(`auth:refresh:${jti}`)),
    deleteRefreshToken: (jti) => safe(() => client.del(`auth:refresh:${jti}`)),
    revokeAccessToken: ({ jti, ttlSeconds }) =>
      ttlSeconds > 0
        ? safe(() => client.set(`auth:revoked:access:${jti}`, '1', 'EX', ttlSeconds))
        : Promise.resolve(null),
    isAccessTokenRevoked: (jti) =>
      safe(async () => Boolean(await client.exists(`auth:revoked:access:${jti}`))),
  };
}
