import { AppError } from '../utils/app-error.js';
import { verifyAccessToken } from '../utils/jwt.js';

export function createAuthenticateMiddleware({ jwtSecret }) {
  return (req, _res, next) => {
    const header = req.get('Authorization');
    if (!header || !/^Bearer [^\s]+$/.test(header))
      return next(new AppError('UNAUTHORIZED', 'Bearer token required', 401));
    try {
      req.auth = verifyAccessToken(header.slice(7), { secret: jwtSecret });
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
