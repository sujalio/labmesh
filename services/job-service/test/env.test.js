import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadEnv } from '../src/config/env.js';
const base = {
  MONGODB_URI: 'mongodb://127.0.0.1:27017/labmesh_jobs',
  JWT_SECRET: 'job-test-secret-with-at-least-32-characters',
};
describe('Job Service environment', () => {
  it('validates worker endpoint and timeout', () => {
    assert.equal(loadEnv(base).executionWorkerUrl, 'http://execution-worker:3100');
    assert.equal(loadEnv(base).workerRequestTimeoutMs, 5000);
    assert.throws(
      () => loadEnv({ ...base, WORKER_REQUEST_TIMEOUT_MS: '0' }),
      /WORKER_REQUEST_TIMEOUT_MS/
    );
  });
  it('uses defaults', () => {
    const env = loadEnv(base);
    assert.equal(env.port, 3004);
    assert.equal(env.nodeEnv, 'development');
    assert.equal(env.mongodbConnectTimeoutMs, 5000);
    assert.equal(env.jwtSecret, base.JWT_SECRET);
  });
  it('accepts custom configuration and trims the secret', () => {
    const env = loadEnv({
      ...base,
      NODE_ENV: 'test',
      PORT: '3104',
      JWT_SECRET: `  ${base.JWT_SECRET}  `,
    });
    assert.equal(env.port, 3104);
    assert.equal(env.nodeEnv, 'test');
    assert.equal(env.jwtSecret, base.JWT_SECRET);
  });
  it('rejects absent URI, invalid port, and missing or short JWT secret', () => {
    for (const uri of [undefined, ' '])
      assert.throws(() => loadEnv({ ...base, MONGODB_URI: uri }), /MONGODB_URI/);
    for (const port of ['0', 'abc', '65536'])
      assert.throws(() => loadEnv({ ...base, PORT: port }), /PORT/);
    for (const secret of [undefined, '', 'short'])
      assert.throws(() => loadEnv({ ...base, JWT_SECRET: secret }), /JWT_SECRET/);
    assert.equal(loadEnv({ ...base, JWT_SECRET: 'x'.repeat(32) }).jwtSecret.length, 32);
  });
});
