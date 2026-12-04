import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadEnv } from '../src/config/env.js';
const base = {
  MONGODB_URI: 'mongodb://127.0.0.1:27017/labmesh_jobs',
  JWT_SECRET: 'job-test-secret-with-at-least-32-characters',
  INTERNAL_SERVICE_TOKEN: 'internal-test-token-that-is-at-least-32-chars',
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
    assert.deepEqual(env.kafkaBrokers, ['kafka:9092']);
    assert.equal(env.kafkaClientId, 'job-service');
    assert.equal(env.kafkaTopic, 'job-events');
    assert.equal(env.rabbitmqUrl, '');
    assert.equal(env.rabbitmqExchange, 'labmesh.jobs.direct');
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
  it('validates Kafka broker addresses and pre-provisioned topics', () => {
    assert.deepEqual(loadEnv({ ...base, KAFKA_BROKERS: 'kafka:9092,broker:9092' }).kafkaBrokers, [
      'kafka:9092',
      'broker:9092',
    ]);
    assert.throws(() => loadEnv({ ...base, KAFKA_BROKERS: 'not-a-broker' }), /KAFKA_BROKERS/);
    assert.throws(() => loadEnv({ ...base, KAFKA_TOPIC: 'new-topic' }), /service event topic/);
  });
  it('validates RabbitMQ URL and internal callback token', () => {
    assert.equal(
      loadEnv({ ...base, RABBITMQ_URL: 'amqp://user:pass@rabbitmq:5672/' }).rabbitmqUrl,
      'amqp://user:pass@rabbitmq:5672/'
    );
    assert.throws(() => loadEnv({ ...base, RABBITMQ_URL: 'http://rabbitmq' }), /RABBITMQ_URL/);
    assert.throws(
      () => loadEnv({ ...base, INTERNAL_SERVICE_TOKEN: 'short' }),
      /INTERNAL_SERVICE_TOKEN/
    );
  });
});

it('accepts optional Redis URL and rejects unsupported schemes', () => {
  assert.equal(loadEnv(base).redisUrl, '');
  const valid = loadEnv({ ...base, REDIS_URL: 'rediss://cache.example.test:6380' });
  assert.equal(valid.redisUrl, 'rediss://cache.example.test:6380');
  assert.throws(() => loadEnv({ ...base, REDIS_URL: 'http://cache.example.test' }), /REDIS_URL/);
});
