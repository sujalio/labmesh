import { ROLES } from '../constants/roles.js';
import {
  validateLoginInput,
  validateRoleUpdateInput,
  validateSignupInput,
  validateRefreshInput,
  validateLogoutInput,
} from '../validators/auth.validator.js';
import { AppError } from '../utils/app-error.js';
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from '../utils/password.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../utils/jwt.js';
import { logger } from '../utils/logger.js';

const pageInt = (raw, fallback, min, max) => {
  const value = Number(raw);
  return Number.isSafeInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
};

async function publishBestEffort(eventType, publish) {
  try {
    await publish();
  } catch (error) {
    logger.warn(
      { event: 'kafka_publish_failed', eventType, errName: error?.name || 'Error' },
      'User event publish failed'
    );
  }
}

export function createAuthService({
  userRepository,
  tokenRepository,
  eventPublisher,
  jwtSecret,
  jwtExpiresIn,
  jwtRefreshSecret,
  jwtRefreshExpiresIn,
}) {
  const issue = async (user) => {
    const access = signAccessToken(
      { userId: user.id, email: user.email, role: user.role },
      { secret: jwtSecret, expiresIn: jwtExpiresIn }
    );
    const refresh = signRefreshToken(
      { userId: user.id },
      { secret: jwtRefreshSecret, expiresIn: jwtRefreshExpiresIn }
    );
    await tokenRepository?.saveRefreshToken({
      jti: refresh.jti,
      userId: user.id,
      ttlSeconds: refresh.ttlSeconds,
    });
    return {
      user,
      accessToken: access.token,
      refreshToken: refresh.token,
      tokenType: 'Bearer',
      expiresIn: jwtExpiresIn,
      refreshExpiresIn: jwtRefreshExpiresIn,
    };
  };
  return {
    async signup(rawBody) {
      const { email, password } = validateSignupInput(rawBody);
      if (await userRepository.findByEmail(email))
        throw new AppError('EMAIL_ALREADY_EXISTS', 'Email already exists', 409);
      try {
        const user = await userRepository.create({
          email,
          passwordHash: await hashPassword(password),
          role: ROLES.USER,
        });
        const result = await issue(user);
        await publishBestEffort('USER_CREATED', () => eventPublisher?.publishUserCreated(user));
        return result;
      } catch (error) {
        if (error.code === 11000)
          throw new AppError('EMAIL_ALREADY_EXISTS', 'Email already exists', 409);
        throw error;
      }
    },
    async login(rawBody) {
      const { email, password } = validateLoginInput(rawBody);
      const record = await userRepository.findByEmail(email, { includePasswordHash: true });
      const valid = await verifyPassword(password, record?.passwordHash || DUMMY_PASSWORD_HASH);
      if (!record || !valid)
        throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
      const user = {
        id: record.id,
        email: record.email,
        role: record.role,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      };
      return issue(user);
    },
    async refresh(rawBody) {
      const { refreshToken } = validateRefreshInput(rawBody);
      const claims = verifyRefreshToken(refreshToken, { secret: jwtRefreshSecret });
      const stored = await tokenRepository.consumeRefreshToken(claims.jti);
      if (!stored || String(stored) !== String(claims.userId))
        throw new AppError(
          'INVALID_REFRESH_TOKEN',
          'Refresh token is invalid or has already been used',
          401
        );
      const user = await userRepository.findById(claims.userId);
      if (!user)
        throw new AppError('USER_NOT_FOUND', 'Authentication credentials are no longer valid', 401);
      return issue(user);
    },
    async logout({ auth, body }) {
      const { refreshToken } = validateLogoutInput(body);
      const ttlSeconds = Math.max(1, auth.exp - Math.floor(Date.now() / 1000));
      await tokenRepository.revokeAccessToken({ jti: auth.jti, ttlSeconds });
      if (refreshToken) {
        const claims = verifyRefreshToken(refreshToken, { secret: jwtRefreshSecret });
        if (String(claims.userId) !== String(auth.userId))
          throw new AppError('INVALID_REFRESH_TOKEN', 'Refresh token is invalid', 401);
        await tokenRepository.deleteRefreshToken(claims.jti);
      }
      return { loggedOut: true };
    },
    async getCurrentUser(userId) {
      const user = await userRepository.findById(userId);
      if (!user) throw new AppError('USER_NOT_FOUND', 'User not found', 401);
      return { user };
    },
    async listUsers({ limit, offset } = {}) {
      return {
        users: await userRepository.listUsers({
          limit: pageInt(limit, 50, 1, 100),
          offset: pageInt(offset, 0, 0, Number.MAX_SAFE_INTEGER),
        }),
      };
    },
    async updateUserRole({ actorUserId, targetUserId, role }) {
      const validated = validateRoleUpdateInput({ role });
      if (String(actorUserId) === String(targetUserId) && validated.role !== ROLES.ADMIN)
        throw new AppError('CANNOT_DEMOTE_SELF', 'Admins cannot demote their own account', 400);
      const user = await userRepository.updateRole(targetUserId, validated.role);
      if (!user) throw new AppError('USER_NOT_FOUND', 'User not found', 404);
      await publishBestEffort('USER_ROLE_UPDATED', () =>
        eventPublisher?.publishUserRoleUpdated({ user, actorUserId })
      );
      return { user };
    },
  };
}
