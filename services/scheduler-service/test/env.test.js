import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadEnv } from '../src/config/env.js';

const base = {
  MONGODB_URI: 'mongodb://127.0.0.1:27017/labmesh_scheduler',
  JWT_SECRET: 'scheduler-test-secret-with-32-characters',
};
describe('Scheduler environment', () => {
  it('uses defaults', () => {
    const env = loadEnv(base);
    assert.equal(env.port, 3003);
    assert.equal(env.nodeEnv, 'development');
    assert.equal(env.mongodbConnectTimeoutMs, 5000);
    assert.equal(env.mongodbReadinessTimeoutMs, 2000);
    assert.equal(env.mongodbRetryIntervalMs, 5000);
    assert.equal(env.jwtSecret, base.JWT_SECRET);
    assert.deepEqual(env.kafkaBrokers, ['kafka:9092']);
    assert.equal(env.kafkaClientId, 'scheduler-service');
    assert.equal(env.kafkaTopic, 'request-events');
  });
  it('accepts custom values and trims the JWT secret', () => {
    const env = loadEnv({
      ...base,
      NODE_ENV: 'test',
      PORT: '3103',
      JWT_SECRET: `  ${base.JWT_SECRET}  `,
      MONGODB_CONNECT_TIMEOUT_MS: '6000',
    });
    assert.equal(env.port, 3103);
    assert.equal(env.nodeEnv, 'test');
    assert.equal(env.jwtSecret, base.JWT_SECRET);
    assert.equal(env.mongodbConnectTimeoutMs, 6000);
  });
  it('rejects missing MongoDB URI', () => {
    for (const uri of [undefined, '  '])
      assert.throws(() => loadEnv({ ...base, MONGODB_URI: uri }), /MONGODB_URI/);
  });
  it('rejects invalid port', () => {
    for (const port of ['0', 'abc', '65536'])
      assert.throws(() => loadEnv({ ...base, PORT: port }), /PORT/);
  });
  it('validates Kafka broker addresses and pre-provisioned topics', () => {
    assert.deepEqual(loadEnv({ ...base, KAFKA_BROKERS: 'kafka:9092,broker:9092' }).kafkaBrokers, [
      'kafka:9092',
      'broker:9092',
    ]);
    assert.throws(() => loadEnv({ ...base, KAFKA_BROKERS: 'not-a-broker' }), /KAFKA_BROKERS/);
    assert.throws(() => loadEnv({ ...base, KAFKA_TOPIC: 'new-topic' }), /service event topic/);
  });
  it('requires a 32-character JWT secret', () => {
    for (const secret of [undefined, '', 'short', ' '.repeat(40)])
      assert.throws(() => loadEnv({ ...base, JWT_SECRET: secret }), /JWT_SECRET/);
    assert.equal(loadEnv({ ...base, JWT_SECRET: 'x'.repeat(32) }).jwtSecret.length, 32);
  });
});

it('accepts optional Redis URL and rejects unsupported schemes', () => {
  assert.equal(loadEnv(base).redisUrl, '');
  const valid = loadEnv({ ...base, REDIS_URL: 'rediss://cache.example.test:6380' });
  assert.equal(valid.redisUrl, 'rediss://cache.example.test:6380');
  assert.throws(() => loadEnv({ ...base, REDIS_URL: 'http://cache.example.test' }), /REDIS_URL/);
});
