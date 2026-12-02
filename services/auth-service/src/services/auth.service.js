import { ROLES } from '../constants/roles.js';
import {
  validateLoginInput,
  validateRoleUpdateInput,
  validateSignupInput,
} from '../validators/auth.validator.js';
import { AppError } from '../utils/app-error.js';
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from '../utils/password.js';
import { signAccessToken } from '../utils/jwt.js';

const pageInt = (raw, fallback, min, max) => {
  const value = Number(raw);
  return Number.isSafeInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
};

export function createAuthService({ userRepository, jwtSecret, jwtExpiresIn }) {
  const issue = (user) => ({
    user,
    accessToken: signAccessToken(
      { userId: user.id, email: user.email, role: user.role },
      { secret: jwtSecret, expiresIn: jwtExpiresIn }
    ),
    tokenType: 'Bearer',
    expiresIn: jwtExpiresIn,
  });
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
        return issue(user);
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
      return { user };
    },
  };
}
