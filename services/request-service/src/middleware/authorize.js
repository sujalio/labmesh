import { AppError } from '../utils/app-error.js';

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.auth) return next(new AppError('UNAUTHORIZED', 'Authentication required', 401));
    if (!allowedRoles.includes(req.auth.role))
      return next(new AppError('FORBIDDEN', 'Insufficient permissions', 403));
    return next();
  };
}
