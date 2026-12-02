import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { AppError } from './app-error.js';

export function parseDurationToSeconds(duration) {
  const match = /^([1-9]\d*)([smhd])$/.exec(duration);
  if (!match) throw new Error('Invalid token duration');
  const multipliers = { s: 1, m: 60, h: 3600, d: 86400 };
  const seconds = Number(match[1]) * multipliers[match[2]];
  if (!Number.isSafeInteger(seconds) || seconds < 1) throw new Error('Invalid token duration');
  return seconds;
}

export function signAccessToken({ userId, email, role }, { secret, expiresIn }) {
  const jti = randomUUID();
  return {
    token: jwt.sign({ email, role, type: 'access' }, secret, {
      algorithm: 'HS256',
      issuer: 'labmesh-auth',
      subject: String(userId),
      expiresIn,
      jwtid: jti,
    }),
    jti,
    ttlSeconds: parseDurationToSeconds(expiresIn),
  };
}

export function signRefreshToken({ userId }, { secret, expiresIn }) {
  const jti = randomUUID();
  return {
    token: jwt.sign({ type: 'refresh' }, secret, {
      algorithm: 'HS256',
      issuer: 'labmesh-auth',
      subject: String(userId),
      expiresIn,
      jwtid: jti,
    }),
    jti,
    ttlSeconds: parseDurationToSeconds(expiresIn),
  };
}

export function verifyAccessToken(token, { secret }) {
  try {
    const payload = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      issuer: 'labmesh-auth',
    });
    if (
      !payload.sub ||
      !payload.email ||
      !payload.role ||
      payload.type !== 'access' ||
      !payload.jti
    )
      throw new Error('Missing claims');
    return {
      userId: payload.sub,
      email: payload.email,
      role: payload.role,
      jti: payload.jti,
      exp: payload.exp,
    };
  } catch (error) {
    if (error.name === 'TokenExpiredError')
      throw new AppError('TOKEN_EXPIRED', 'Token expired', 401);
    throw new AppError('INVALID_TOKEN', 'Invalid token', 401);
  }
}

export function verifyRefreshToken(token, { secret }) {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: 'labmesh-auth' });
    if (payload.type !== 'refresh' || !payload.sub || !payload.jti)
      throw new Error('Invalid claims');
    return { userId: payload.sub, jti: payload.jti, exp: payload.exp };
  } catch (error) {
    if (error.name === 'TokenExpiredError')
      throw new AppError('REFRESH_TOKEN_EXPIRED', 'Refresh token expired', 401);
    throw new AppError('INVALID_REFRESH_TOKEN', 'Refresh token is invalid', 401);
  }
}
