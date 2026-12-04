import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { AppError } from '../utils/app-error.js';

export function createInternalAuth({ internalServiceToken }) {
  return (req, _res, next) => {
    const provided = req.get('X-Internal-Service-Token') || '';
    const expected = internalServiceToken || '';
    const valid =
      Buffer.byteLength(provided) === Buffer.byteLength(expected) &&
      expected.length > 0 &&
      timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
    if (!valid)
      return next(
        new AppError('INTERNAL_UNAUTHORIZED', 'Internal service authentication required', 401)
      );
    return next();
  };
}
