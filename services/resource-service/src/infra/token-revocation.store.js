import { AppError } from '../utils/app-error.js';

export function createTokenRevocationStore(redisClient) {
  const client = redisClient.raw || redisClient;
  return {
    async isAccessTokenRevoked(jti) {
      try {
        return Boolean(await client.exists(`auth:revoked:access:${jti}`));
      } catch {
        throw new AppError(
          'AUTH_STORE_UNAVAILABLE',
          'Authentication session store is temporarily unavailable',
          503
        );
      }
    },
  };
}
