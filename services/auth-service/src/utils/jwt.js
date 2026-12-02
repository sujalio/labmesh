import jwt from 'jsonwebtoken';
import { AppError } from './app-error.js';

export function signAccessToken({ userId, email, role }, { secret, expiresIn }) {
  return jwt.sign({ email, role }, secret, {
    algorithm: 'HS256',
    issuer: 'labmesh-auth',
    subject: String(userId),
    expiresIn,
  });
}

export function verifyAccessToken(token, { secret }) {
  try {
    const payload = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      issuer: 'labmesh-auth',
    });
    if (!payload.sub || !payload.email || !payload.role) throw new Error('Missing claims');
    return { userId: payload.sub, email: payload.email, role: payload.role };
  } catch (error) {
    if (error.name === 'TokenExpiredError')
      throw new AppError('TOKEN_EXPIRED', 'Token expired', 401);
    throw new AppError('INVALID_TOKEN', 'Invalid token', 401);
  }
}
