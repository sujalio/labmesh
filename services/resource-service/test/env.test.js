import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadEnv } from '../src/config/env.js';

const base = {
  MONGODB_URI: 'mongodb://127.0.0.1:27017/labmesh_resources',
  JWT_SECRET: 'test-secret-that-is-at-least-32-characters',
};

describe('Resource Service environment', () => {
  it('uses the service defaults', () => {
    const env = loadEnv(base);
    assert.equal(env.nodeEnv, 'development');
    assert.equal(env.port, 3002);
    assert.equal(env.mongodbConnectTimeoutMs, 5000);
    assert.equal(env.mongodbReadinessTimeoutMs, 2000);
    assert.equal(env.mongodbRetryIntervalMs, 5000);
    assert.equal(env.jwtSecret, base.JWT_SECRET);
  });

  it('accepts custom valid values and trims the JWT secret', () => {
    const env = loadEnv({
      ...base,
      NODE_ENV: 'test',
      PORT: '3102',
      JWT_SECRET: `  ${base.JWT_SECRET}  `,
      MONGODB_CONNECT_TIMEOUT_MS: '6000',
      MONGODB_READINESS_TIMEOUT_MS: '3000',
      MONGODB_RETRY_INTERVAL_MS: '2000',
    });
    assert.equal(env.nodeEnv, 'test');
    assert.equal(env.port, 3102);
    assert.equal(env.jwtSecret, base.JWT_SECRET);
    assert.equal(env.mongodbConnectTimeoutMs, 6000);
  });

  it('rejects missing and blank MongoDB URIs', () => {
    for (const uri of [undefined, '  ']) {
      assert.throws(() => loadEnv({ ...base, MONGODB_URI: uri }), /MONGODB_URI/);
    }
  });

  it('rejects invalid ports', () => {
    for (const port of ['0', 'abc', '65536']) {
      assert.throws(() => loadEnv({ ...base, PORT: port }), /PORT/);
    }
  });

  it('requires a JWT secret with at least 32 trimmed characters', () => {
    for (const secret of [undefined, '', 'short', ' '.repeat(40)]) {
      assert.throws(() => loadEnv({ ...base, JWT_SECRET: secret }), /JWT_SECRET/);
    }
    assert.equal(loadEnv({ ...base, JWT_SECRET: 'x'.repeat(32) }).jwtSecret.length, 32);
  });
});
