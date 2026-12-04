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
