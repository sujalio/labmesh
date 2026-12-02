import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createAuthService } from '../src/services/auth.service.js';
import { hashPassword, verifyPassword, DUMMY_PASSWORD_HASH } from '../src/utils/password.js';
import { signAccessToken, verifyAccessToken } from '../src/utils/jwt.js';

const secret = 's'.repeat(32);
const password = 'StrongPass123';

function setup() {
  const records = new Map();
  let nextId = 1;
  const strip = (record, includePasswordHash = false) =>
    record && {
      id: record.id,
      email: record.email,
      role: record.role,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      ...(includePasswordHash ? { passwordHash: record.passwordHash } : {}),
    };
  const repository = {
    async create({ email, passwordHash, role }) {
      const now = new Date();
      const record = {
        id: String(nextId++),
        email,
        passwordHash,
        role,
        createdAt: now,
        updatedAt: now,
      };
      records.set(record.id, record);
      return strip(record);
    },
    async findByEmail(email, { includePasswordHash = false } = {}) {
      return strip(
        [...records.values()].find((item) => item.email === email),
        includePasswordHash
      );
    },
    async findById(id) {
      return strip(records.get(String(id)));
    },
    async listUsers({ limit, offset }) {
      return [...records.values()]
        .reverse()
        .slice(offset, offset + limit)
        .map((item) => strip(item));
    },
    async updateRole(id, role) {
      const record = records.get(String(id));
      if (!record) return null;
      record.role = role;
      record.updatedAt = new Date();
      return strip(record);
    },
  };
  const refreshTokens = new Map(),
    revoked = new Set(),
    published = [];
  const tokenRepository = {
    async saveRefreshToken({ jti, userId }) {
      refreshTokens.set(jti, String(userId));
    },
    async consumeRefreshToken(jti) {
      const value = refreshTokens.get(jti) || null;
      refreshTokens.delete(jti);
      return value;
    },
    async deleteRefreshToken(jti) {
      refreshTokens.delete(jti);
    },
    async revokeAccessToken({ jti }) {
      revoked.add(jti);
    },
    async isAccessTokenRevoked(jti) {
      return revoked.has(jti);
    },
  };
  const eventPublisher = {
    async publishUserCreated(user) {
      published.push({ eventType: 'USER_CREATED', user });
    },
    async publishUserRoleUpdated(data) {
      published.push({ eventType: 'USER_ROLE_UPDATED', ...data });
    },
  };
  const authService = createAuthService({
    userRepository: repository,
    tokenRepository,
    eventPublisher,
    jwtSecret: secret,
    jwtExpiresIn: '15m',
    jwtRefreshSecret: 'r'.repeat(32),
    jwtRefreshExpiresIn: '7d',
  });
  const app = createApp({ authService, jwtSecret: secret, tokenRepository, enableLogging: false });
  const seed = async (email, role) =>
    repository.create({ email, passwordHash: await hashPassword(password), role });
  const token = (user) =>
    signAccessToken(
      { userId: user.id, email: user.email, role: user.role },
      { secret, expiresIn: '15m' }
    ).token;
  return {
    app,
    repository,
    records,
    seed,
    token,
    tokenRepository,
    eventPublisher,
    refreshTokens,
    revoked,
    published,
  };
}

describe('Auth password and JWT utilities', () => {
  it('hashes with unique salts and verifies without accepting wrong passwords', async () => {
    const first = await hashPassword(password);
    const second = await hashPassword(password);
    assert.match(first, /^scrypt\$16384\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
    assert.notEqual(first, second);
    assert.equal(await verifyPassword(password, first), true);
    assert.equal(await verifyPassword('wrong', first), false);
    assert.equal(await verifyPassword('wrong', DUMMY_PASSWORD_HASH), false);
    assert.equal(await verifyPassword(password, 'invalid'), false);
  });

  it('signs role claims and rejects tampering, wrong secrets, and expiry', () => {
    const token = signAccessToken(
      { userId: '123', email: 'a@example.com', role: 'admin' },
      { secret, expiresIn: '15m' }
    ).token;
    assert.deepEqual(verifyAccessToken(token, { secret }), {
      userId: '123',
      email: 'a@example.com',
      role: 'admin',
      jti: verifyAccessToken(token, { secret }).jti,
      exp: verifyAccessToken(token, { secret }).exp,
    });
    assert.throws(() => verifyAccessToken(`${token}x`, { secret }), { code: 'INVALID_TOKEN' });
    assert.throws(() => verifyAccessToken(token, { secret: 'z'.repeat(32) }), {
      code: 'INVALID_TOKEN',
    });
    const expired = jwt.sign({ email: 'a@example.com', role: 'user' }, secret, {
      algorithm: 'HS256',
      issuer: 'labmesh-auth',
      subject: '123',
      expiresIn: -1,
    });
    assert.throws(() => verifyAccessToken(expired, { secret }), { code: 'TOKEN_EXPIRED' });
  });
});

describe('Auth HTTP API', () => {
  it('forces user role on signup and normalizes email without leaking a hash', async () => {
    const { app, refreshTokens, published } = setup();
    const res = await request(app)
      .post('/signup')
      .send({ email: '  USER@Example.com ', password, role: 'admin' });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.email, 'user@example.com');
    assert.equal(res.body.data.user.role, 'user');
    assert.equal(res.body.data.user.passwordHash, undefined);
    assert.equal(res.body.data.tokenType, 'Bearer');
    assert.ok(res.body.data.accessToken);
    assert.ok(res.body.data.refreshToken);
    assert.equal(res.body.data.refreshExpiresIn, '7d');
    assert.equal(refreshTokens.size, 1);
    assert.equal(published[0].eventType, 'USER_CREATED');
    assert.equal(published[0].user.email, 'user@example.com');
    assert.equal(JSON.stringify(published).includes(res.body.data.accessToken), false);
    assert.equal(JSON.stringify(published).includes(res.body.data.refreshToken), false);
  });

  it('returns duplicate email 409, including a duplicate-key race', async () => {
    const { app, repository } = setup();
    const body = { email: 'user@example.com', password };
    assert.equal((await request(app).post('/signup').send(body)).status, 201);
    assert.equal((await request(app).post('/signup').send(body)).status, 409);
    repository.findByEmail = async () => null;
    repository.create = async () => {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    };
    const raced = await request(app).post('/signup').send(body);
    assert.equal(raced.status, 409);
    assert.equal(raced.body.error.code, 'EMAIL_ALREADY_EXISTS');
  });

  it('completes signup when the event publisher fails', async () => {
    const { app, eventPublisher } = setup();
    eventPublisher.publishUserCreated = async () => {
      throw new Error('broker unavailable');
    };
    const result = await request(app)
      .post('/signup')
      .send({ email: 'publisher-down@example.com', password });
    assert.equal(result.status, 201);
    assert.ok(result.body.data.accessToken);
    assert.ok(result.body.data.refreshToken);
  });

  it('rejects bad signup input and malformed or oversized JSON safely', async () => {
    const { app } = setup();
    const invalid = await request(app).post('/signup').send({ email: 'bad', password: 'short' });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
    const malformed = await request(app)
      .post('/signup')
      .set('Content-Type', 'application/json')
      .send('{bad');
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error.code, 'INVALID_JSON');
    const large = await request(app)
      .post('/signup')
      .send({ data: 'x'.repeat(17000) });
    assert.equal(large.status, 413);
    assert.equal(large.body.error.code, 'PAYLOAD_TOO_LARGE');
  });

  it('uses one login endpoint for user and admin, with normalized email and generic failures', async () => {
    const { app, seed, refreshTokens } = setup();
    await seed('user@example.com', 'user');
    await seed('admin@example.com', 'admin');
    for (const role of ['user', 'admin']) {
      const res = await request(app)
        .post('/login')
        .send({ email: `  ${role.toUpperCase()}@EXAMPLE.COM `, password });
      assert.equal(res.status, 200);
      assert.equal(res.body.data.user.role, role);
      assert.equal(res.body.data.user.passwordHash, undefined);
      assert.ok(res.body.data.accessToken);
      assert.ok(res.body.data.refreshToken);
      assert.equal(res.body.data.refreshExpiresIn, '7d');
    }
    assert.equal(refreshTokens.size, 2);
    for (const email of ['user@example.com', 'missing@example.com']) {
      const res = await request(app).post('/login').send({ email, password: 'Wrong123' });
      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'INVALID_CREDENTIALS');
      assert.equal(res.body.error.message, 'Invalid email or password');
    }
  });

  it('protects /me and detects a deleted user', async () => {
    const { app, seed, token, records } = setup();
    const user = await seed('user@example.com', 'user');
    assert.equal((await request(app).get('/me')).status, 401);
    assert.equal((await request(app).get('/me').set('Authorization', 'Bad token')).status, 401);
    const expired = jwt.sign({ email: user.email, role: user.role, type: 'access' }, secret, {
      algorithm: 'HS256',
      issuer: 'labmesh-auth',
      subject: user.id,
      jwtid: 'expired-jti',
      expiresIn: -1,
    });
    assert.equal(
      (await request(app).get('/me').set('Authorization', `Bearer ${expired}`)).body.error.code,
      'TOKEN_EXPIRED'
    );
    assert.equal(
      (
        await request(app)
          .get('/me')
          .set('Authorization', `Bearer ${token(user)}`)
      ).body.data.user.role,
      'user'
    );
    records.delete(user.id);
    const deleted = await request(app)
      .get('/me')
      .set('Authorization', `Bearer ${token(user)}`);
    assert.equal(deleted.status, 401);
    assert.equal(deleted.body.error.code, 'USER_NOT_FOUND');
  });

  it('rotates refresh tokens once and rejects replay', async () => {
    const { app, repository, refreshTokens, published, token } = setup();
    const signup = await request(app)
      .post('/signup')
      .send({ email: 'rotate@example.com', password });
    const oldRefreshToken = signup.body.data.refreshToken;
    await repository.updateRole(signup.body.data.user.id, 'admin');
    assert.equal(refreshTokens.size, 1);

    const rotated = await request(app).post('/refresh').send({ refreshToken: oldRefreshToken });
    assert.equal(rotated.status, 200);
    assert.ok(rotated.body.data.accessToken);
    assert.ok(rotated.body.data.refreshToken);
    assert.notEqual(rotated.body.data.refreshToken, oldRefreshToken);
    assert.equal(rotated.body.data.user.role, 'admin');
    assert.equal(refreshTokens.size, 1);

    const replay = await request(app).post('/refresh').send({ refreshToken: oldRefreshToken });
    assert.equal(replay.status, 401);
    assert.equal(replay.body.error.code, 'INVALID_REFRESH_TOKEN');
    const accessAsRefresh = await request(app)
      .post('/refresh')
      .send({ refreshToken: token(rotated.body.data.user) });
    assert.equal(accessAsRefresh.status, 401);
    assert.equal(accessAsRefresh.body.error.code, 'INVALID_REFRESH_TOKEN');
    assert.equal(published.filter((event) => event.eventType === 'USER_CREATED').length, 1);
  });

  it('rejects refresh tokens as bearer access tokens and revokes access on logout', async () => {
    const { app, revoked, refreshTokens } = setup();
    const signup = await request(app)
      .post('/signup')
      .send({ email: 'logout@example.com', password });
    const refreshToken = signup.body.data.refreshToken;
    assert.equal(
      (await request(app).get('/me').set('Authorization', `Bearer ${refreshToken}`)).status,
      401
    );

    const logout = await request(app)
      .post('/logout')
      .set('Authorization', `Bearer ${signup.body.data.accessToken}`)
      .send({ refreshToken });
    assert.equal(logout.status, 200);
    assert.equal(logout.body.data.loggedOut, true);
    assert.equal(refreshTokens.size, 0);
    const afterLogout = await request(app)
      .get('/me')
      .set('Authorization', `Bearer ${signup.body.data.accessToken}`);
    assert.equal(afterLogout.status, 401);
    assert.equal(afterLogout.body.error.code, 'TOKEN_REVOKED');

    assert.equal(revoked.size, 1);
  });

  it('returns 503 when Redis session or revocation operations fail', async () => {
    const { app, tokenRepository, seed, token } = setup();
    const user = await seed('redis-down@example.com', 'user');
    const signup = await request(app)
      .post('/signup')
      .send({ email: 'refresh-down@example.com', password });
    tokenRepository.isAccessTokenRevoked = async () => {
      throw Object.assign(new Error('offline'), {
        code: 'AUTH_STORE_UNAVAILABLE',
        statusCode: 503,
      });
    };
    const denied = await request(app)
      .get('/me')
      .set('Authorization', `Bearer ${token(user)}`);
    assert.equal(denied.status, 503);

    tokenRepository.consumeRefreshToken = async () => {
      throw Object.assign(new Error('offline'), {
        code: 'AUTH_STORE_UNAVAILABLE',
        statusCode: 503,
      });
    };
    const failedRefresh = await request(app)
      .post('/refresh')
      .send({ refreshToken: signup.body.data.refreshToken });
    assert.equal(failedRefresh.status, 503);

    tokenRepository.isAccessTokenRevoked = async () => false;
    tokenRepository.revokeAccessToken = async () => {
      throw Object.assign(new Error('offline'), {
        code: 'AUTH_STORE_UNAVAILABLE',
        statusCode: 503,
      });
    };
    const failedLogout = await request(app)
      .post('/logout')
      .set('Authorization', `Bearer ${token(user)}`)
      .send({});
    assert.equal(failedLogout.status, 503);
  });

  it('enforces admin role, lists safe users, and manages roles without self-demotion', async () => {
    const { app, seed, token, published } = setup();
    const user = await seed('user@example.com', 'user');
    const admin = await seed('admin@example.com', 'admin');
    const path = `/admin/users/${user.id}/role`;
    assert.equal((await request(app).get('/admin/users')).status, 401);
    assert.equal((await request(app).patch(path).send({ role: 'admin' })).status, 401);
    assert.equal(
      (
        await request(app)
          .get('/admin/users')
          .set('Authorization', `Bearer ${token(user)}`)
      ).status,
      403
    );
    assert.equal(
      (
        await request(app)
          .patch(path)
          .set('Authorization', `Bearer ${token(user)}`)
          .send({ role: 'admin' })
      ).body.error.code,
      'FORBIDDEN'
    );
    const listed = await request(app)
      .get('/admin/users')
      .set('Authorization', `Bearer ${token(admin)}`);
    assert.equal(listed.status, 200);
    assert.equal(listed.body.data.users.length, 2);
    assert.equal(listed.body.data.users[0].passwordHash, undefined);
    for (const role of ['admin', 'user']) {
      const changed = await request(app)
        .patch(path)
        .set('Authorization', `Bearer ${token(admin)}`)
        .send({ role });
      assert.equal(changed.status, 200);
      assert.equal(changed.body.data.user.role, role);
    }
    assert.equal(published.filter((event) => event.eventType === 'USER_ROLE_UPDATED').length, 2);
    const self = await request(app)
      .patch(`/admin/users/${admin.id}/role`)
      .set('Authorization', `Bearer ${token(admin)}`)
      .send({ role: 'user' });
    assert.equal(self.status, 400);
    assert.equal(self.body.error.code, 'CANNOT_DEMOTE_SELF');
    assert.equal(
      (
        await request(app)
          .patch(path)
          .set('Authorization', `Bearer ${token(admin)}`)
          .send({ role: 'owner' })
      ).status,
      400
    );
    assert.equal(
      (
        await request(app)
          .patch('/admin/users/unknown/role')
          .set('Authorization', `Bearer ${token(admin)}`)
          .send({ role: 'user' })
      ).status,
      404
    );
  });
});
