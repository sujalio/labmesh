import { AppError } from '../utils/app-error.js';
import { verifyAccessToken } from '../utils/jwt.js';
export function createAuthenticateMiddleware({ jwtSecret, tokenRevocationStore }) {
  return async (req, _res, next) => {
    const h = req.get('Authorization');
    if (!h || !/^Bearer [^\s]+$/.test(h))
      return next(new AppError('UNAUTHORIZED', 'Bearer token required', 401));
    try {
      const verified = verifyAccessToken(h.slice(7), { secret: jwtSecret });
      if (
        tokenRevocationStore &&
        verified.jti &&
        (await tokenRevocationStore.isAccessTokenRevoked(verified.jti))
      )
        throw new AppError('TOKEN_REVOKED', 'Token has been revoked', 401);
      req.auth = verified;
      return next();
    } catch (e) {
      return next(e);
    }
  };
}
