import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';

describe('Auth Service Shell HTTP API Tests', () => {
  it('GET /health/live returns HTTP 200 and process status without database query', async () => {
    // enableLogging: false to keep test output clean
    const app = createApp({ enableLogging: false });

    const res = await request(app).get('/health/live');

    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.service, 'auth-service');
    assert.ok(typeof res.body.uptimeSeconds === 'number');
    assert.ok(res.body.timestamp);
  });

  it('GET /health/ready returns HTTP 200 when database readiness check succeeds (Stubbed Checker)', async () => {
    // Explicit stub: simulates successful MongoDB readiness ping
    const stubDbChecker = async (_timeoutMs) => ({ ready: true });

    const app = createApp({
      enableLogging: false,
      dbChecker: stubDbChecker,
    });

    const res = await request(app).get('/health/ready');

    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.service, 'auth-service');
    assert.equal(res.body.database, 'connected');
    assert.ok(res.body.timestamp);
  });

  it('GET /health/ready returns HTTP 503 when database is unavailable (Stubbed Checker)', async () => {
    // Explicit stub: simulates database disconnected or ping timeout
    const stubDbChecker = async (_timeoutMs) => ({
      ready: false,
      reason: 'Database is not connected',
    });

    const app = createApp({
      enableLogging: false,
      dbChecker: stubDbChecker,
    });

    const res = await request(app).get('/health/ready');

    assert.equal(res.status, 503);
    assert.equal(res.body.status, 'unavailable');
    assert.equal(res.body.service, 'auth-service');
    assert.equal(res.body.database, 'disconnected');
    assert.equal(res.body.reason, 'Database is not connected');
    assert.ok(res.body.timestamp);
    // Verify no credentials, stack traces, or sensitive config leaked
    assert.equal(res.body.stack, undefined);
    assert.equal(res.body.uri, undefined);
  });

  it('includes Redis readiness and returns 503 when Redis is unavailable', async () => {
    const app = createApp({
      enableLogging: false,
      dbChecker: async () => ({ ready: true }),
      redisChecker: async () => ({ ready: false }),
    });

    const res = await request(app).get('/health/ready');

    assert.equal(res.status, 503);
    assert.equal(res.body.database, 'connected');
    assert.equal(res.body.redis, 'disconnected');
  });

  it('Unknown route returns consistent HTTP 404 JSON error response', async () => {
    const app = createApp({ enableLogging: false });

    const res = await request(app).get('/non-existent-endpoint');

    assert.equal(res.status, 404);
    assert.ok(res.body.error);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.ok(res.body.error.message.includes('/non-existent-endpoint'));
  });
});
