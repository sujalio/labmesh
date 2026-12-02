import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadEnv as rawLoadEnv, sanitizeMongoUri } from '../src/config/env.js';

const VALID_JWT_SECRET = 'x'.repeat(32);
const loadEnv = (source = {}) =>
  rawLoadEnv({
    JWT_SECRET: VALID_JWT_SECRET,
    JWT_REFRESH_SECRET: 'r'.repeat(32),
    REDIS_URL: 'redis://localhost:6379',
    KAFKA_BROKERS: 'localhost:9092',
    ...source,
  });

describe('Environment Configuration Validation (loadEnv)', () => {
  it('loads valid configuration with defaults', () => {
    const config = loadEnv({
      MONGODB_URI: 'mongodb://127.0.0.1:27017/test_db',
      JWT_SECRET: VALID_JWT_SECRET,
    });

    assert.equal(config.nodeEnv, 'development');
    assert.equal(config.port, 3000);
    assert.equal(config.mongodbUri, 'mongodb://127.0.0.1:27017/test_db');
    assert.equal(config.mongodbConnectTimeoutMs, 5000);
    assert.equal(config.mongodbReadinessTimeoutMs, 2000);
    assert.equal(config.mongodbRetryIntervalMs, 5000);
    assert.equal(config.jwtSecret, VALID_JWT_SECRET);
    assert.equal(config.jwtExpiresIn, '15m');
  });

  it('parses custom valid values', () => {
    const config = loadEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      MONGODB_URI: 'mongodb://mongodb:27017/auth_prod?replicaSet=rs0',
      MONGODB_CONNECT_TIMEOUT_MS: '10000',
      MONGODB_READINESS_TIMEOUT_MS: '3000',
      MONGODB_RETRY_INTERVAL_MS: '2500',
      JWT_SECRET: VALID_JWT_SECRET,
      JWT_EXPIRES_IN: '2h',
    });

    assert.equal(config.nodeEnv, 'production');
    assert.equal(config.port, 8080);
    assert.equal(config.mongodbConnectTimeoutMs, 10000);
    assert.equal(config.mongodbReadinessTimeoutMs, 3000);
    assert.equal(config.mongodbRetryIntervalMs, 2500);
    assert.equal(config.jwtExpiresIn, '2h');
  });

  it('fails when MONGODB_URI is missing or empty', () => {
    assert.throws(() => loadEnv({}), /Missing required environment variable: MONGODB_URI/);

    assert.throws(
      () => loadEnv({ MONGODB_URI: '   ' }),
      /Missing required environment variable: MONGODB_URI/
    );
  });

  it('fails when PORT is invalid', () => {
    assert.throws(
      () => loadEnv({ PORT: 'abc', MONGODB_URI: 'mongodb://localhost:27017/test' }),
      /Invalid PORT/
    );

    assert.throws(
      () => loadEnv({ PORT: '70000', MONGODB_URI: 'mongodb://localhost:27017/test' }),
      /Invalid PORT/
    );
  });

  it('fails when NODE_ENV is invalid', () => {
    assert.throws(
      () => loadEnv({ NODE_ENV: 'staging', MONGODB_URI: 'mongodb://localhost:27017/test' }),
      /Invalid NODE_ENV "staging"/
    );
  });

  it('fails when timeouts are not positive integers', () => {
    assert.throws(
      () =>
        loadEnv({
          MONGODB_URI: 'mongodb://localhost:27017/test',
          MONGODB_CONNECT_TIMEOUT_MS: '-500',
        }),
      /Invalid MONGODB_CONNECT_TIMEOUT_MS/
    );

    assert.throws(
      () =>
        loadEnv({
          MONGODB_URI: 'mongodb://localhost:27017/test',
          MONGODB_RETRY_INTERVAL_MS: '0',
        }),
      /Invalid MONGODB_RETRY_INTERVAL_MS/
    );
  });

  it('requires a JWT secret of at least 32 trimmed characters', () => {
    const base = { MONGODB_URI: 'mongodb://localhost:27017/test' };
    const required = {
      ...base,
      JWT_REFRESH_SECRET: 'r'.repeat(32),
      REDIS_URL: 'redis://localhost',
      KAFKA_BROKERS: 'localhost:9092',
    };
    assert.throws(() => rawLoadEnv(required), /JWT_SECRET/);
    assert.throws(() => rawLoadEnv({ ...required, JWT_SECRET: 'x'.repeat(31) }), /JWT_SECRET/);
    assert.equal(
      loadEnv({ ...base, JWT_SECRET: `  ${VALID_JWT_SECRET}  ` }).jwtSecret,
      VALID_JWT_SECRET
    );
  });

  it('validates the optional JWT expiry duration', () => {
    const base = { MONGODB_URI: 'mongodb://localhost:27017/test', JWT_SECRET: VALID_JWT_SECRET };
    assert.equal(loadEnv(base).jwtExpiresIn, '15m');
    assert.equal(loadEnv({ ...base, JWT_EXPIRES_IN: '7d' }).jwtExpiresIn, '7d');
    assert.throws(() => loadEnv({ ...base, JWT_EXPIRES_IN: 'tomorrow' }), /JWT_EXPIRES_IN/);
  });

  it('validates refresh secrets, Redis URL, and Kafka brokers/defaults', () => {
    const base = {
      MONGODB_URI: 'mongodb://localhost/test',
      JWT_SECRET: VALID_JWT_SECRET,
      JWT_REFRESH_SECRET: 'r'.repeat(32),
      REDIS_URL: 'rediss://localhost:6379',
      KAFKA_BROKERS: 'kafka:9092,localhost:9093',
    };
    const config = loadEnv(base);
    assert.equal(config.jwtRefreshExpiresIn, '7d');
    assert.deepEqual(config.kafkaBrokers, ['kafka:9092', 'localhost:9093']);
    assert.equal(config.kafkaClientId, 'auth-service');
    assert.equal(config.kafkaUserEventsTopic, 'user-events');
    for (const patch of [
      { JWT_REFRESH_SECRET: undefined },
      { JWT_REFRESH_SECRET: 'short' },
      { JWT_REFRESH_SECRET: VALID_JWT_SECRET },
      { JWT_REFRESH_EXPIRES_IN: 'forever' },
      { REDIS_URL: 'http://bad' },
      { KAFKA_BROKERS: 'kafka:bad' },
      { KAFKA_BROKERS: 'kafka:9092,' },
    ])
      assert.throws(() => loadEnv({ ...base, ...patch }));
  });
});

describe('URI Masking Utility (sanitizeMongoUri)', () => {
  it('masks user credentials in MongoDB connection string', () => {
    const raw = 'mongodb://app_user:secret_pass123@127.0.0.1:27017/auth_db?authSource=admin';
    const sanitized = sanitizeMongoUri(raw);

    assert.equal(sanitized, 'mongodb://***:***@127.0.0.1:27017/auth_db?authSource=admin');
    assert.equal(sanitized.includes('secret_pass123'), false);
    assert.equal(sanitized.includes('app_user'), false);
  });

  it('leaves URI without credentials unmasked', () => {
    const raw = 'mongodb://127.0.0.1:27017/labmesh_auth?replicaSet=rs0';
    assert.equal(sanitizeMongoUri(raw), raw);
  });

  it('returns empty string for null or non-string input', () => {
    assert.equal(sanitizeMongoUri(null), '');
    assert.equal(sanitizeMongoUri(undefined), '');
  });
});
