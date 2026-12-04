import { AppError } from '../utils/app-error.js';
export function requireRole(...roles) {
  return (req, _res, next) =>
    roles.includes(req.auth?.role)
      ? next()
      : next(new AppError('FORBIDDEN', 'Insufficient permissions', req.auth ? 403 : 401));
}
