import jwt from 'jsonwebtoken';
import { AppError } from './app-error.js';
export function verifyAccessToken(token, { secret }) {
  try {
    const p = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: 'labmesh-auth' });
    if (!p.sub || !p.email || !p.role || !p.jti || p.type === 'refresh') throw new Error();
    return { userId: p.sub, email: p.email, role: p.role, jti: p.jti };
  } catch {
    throw new AppError('UNAUTHORIZED', 'Invalid or expired bearer token', 401);
  }
}
