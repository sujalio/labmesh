import jwt from 'jsonwebtoken';
import { ROLES } from '../constants/resource.js';
import { AppError } from './app-error.js';

export function verifyAccessToken(token, { secret }) {
  try {
    const payload = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      issuer: 'labmesh-auth',
    });
    if (
      !payload.sub ||
      !payload.email ||
      !Object.values(ROLES).includes(payload.role) ||
      payload.type === 'refresh'
    )
      throw new Error('Invalid access token claims');
    return {
      userId: payload.sub,
      email: payload.email,
      role: payload.role,
      jti: payload.jti || null,
    };
  } catch (error) {
    if (error.name === 'TokenExpiredError')
      throw new AppError('TOKEN_EXPIRED', 'Token expired', 401);
    throw new AppError('INVALID_TOKEN', 'Invalid token', 401);
  }
}
