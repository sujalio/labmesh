import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadEnv } from '../src/config/env.js';

const base = { MONGODB_URI: 'mongodb://localhost/db', JWT_SECRET: 'x'.repeat(32) };
test('notification env validates JWT and defaults Kafka settings', () => {
  const env = loadEnv(base);
  assert.deepEqual(env.kafkaBrokers, ['kafka:9092']);
  assert.equal(env.kafkaClientId, 'notification-service');
  assert.throws(() => loadEnv({ ...base, JWT_SECRET: 'short' }), /JWT_SECRET/);
});

test('accepts optional Redis URL and rejects unsupported schemes', () => {
  assert.equal(loadEnv(base).redisUrl, '');
  const valid = loadEnv({ ...base, REDIS_URL: 'rediss://cache.example.test:6380' });
  assert.equal(valid.redisUrl, 'rediss://cache.example.test:6380');
  assert.throws(() => loadEnv({ ...base, REDIS_URL: 'http://cache.example.test' }), /REDIS_URL/);
});
