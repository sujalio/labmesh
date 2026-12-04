import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createAuthenticateMiddleware } from '../src/middleware/authenticate.js';

const secret = 'token-revocation-test-secret-at-least-32-chars';
const accessToken = jwt.sign({ email: 'user@example.test', role: 'user' }, secret, {
  algorithm: 'HS256',
  issuer: 'labmesh-auth',
  subject: 'revocation-test-user',
  jwtid: 'revocation-test-jti',
  expiresIn: '5m',
});

function createTestApp(isAccessTokenRevoked) {
  const app = express();
  app.get(
    '/protected',
    createAuthenticateMiddleware({
      jwtSecret: secret,
      tokenRevocationStore: { isAccessTokenRevoked },
    }),
    (_req, res) => res.status(200).json({ ok: true })
  );
  app.use((error, _req, res, _next) =>
    res.status(error.statusCode || 500).json({ error: { code: error.code } })
  );
  return app;
}

describe('notification access-token revocation', () => {
  it('rejects revoked tokens, permits active tokens, and fails closed on store errors', async () => {
    const header = `Bearer ${accessToken}`;
    const revoked = await request(createTestApp(async (jti) => jti === 'revocation-test-jti'))
      .get('/protected')
      .set('Authorization', header);
    assert.equal(revoked.status, 401);
    assert.equal(revoked.body.error.code, 'TOKEN_REVOKED');

    const active = await request(createTestApp(async () => false))
      .get('/protected')
      .set('Authorization', header);
    assert.equal(active.status, 200);

    const unavailable = await request(
      createTestApp(async () => {
        const error = new Error('store unavailable');
        error.code = 'AUTH_STORE_UNAVAILABLE';
        error.statusCode = 503;
        throw error;
      })
    )
      .get('/protected')
      .set('Authorization', header);
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.body.error.code, 'AUTH_STORE_UNAVAILABLE');
  });
});
