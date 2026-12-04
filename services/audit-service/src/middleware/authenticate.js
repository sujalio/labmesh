import { AppError } from '../utils/app-error.js';
import { verifyAccessToken } from '../utils/jwt.js';
export function createAuthenticateMiddleware({ jwtSecret }) {
  return (req, _res, next) => {
    const h = req.get('Authorization');
    if (!h || !/^Bearer [^\s]+$/.test(h))
      return next(new AppError('UNAUTHORIZED', 'Bearer token required', 401));
    try {
      req.auth = verifyAccessToken(h.slice(7), { secret: jwtSecret });
      next();
    } catch (e) {
      next(e);
    }
  };
}
