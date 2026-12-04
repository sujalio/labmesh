import assert from 'node:assert/strict';
import { it } from 'node:test';
import { loadEnv } from '../src/config/env.js';

it('uses worker defaults and validates RabbitMQ callback configuration', () => {
  const env = loadEnv();
  assert.equal(env.port, 3100);
  assert.equal(env.prefetch, 2);
  assert.equal(env.jobServiceUrl, 'http://job-service:3004');
  assert.throws(() => loadEnv({ RABBITMQ_URL: 'amqp://rabbitmq' }), /INTERNAL_SERVICE_TOKEN/);
  assert.throws(
    () => loadEnv({ RABBITMQ_URL: 'http://rabbitmq', INTERNAL_SERVICE_TOKEN: 'x'.repeat(32) }),
    /RABBITMQ_URL/
  );
  assert.equal(
    loadEnv({ RABBITMQ_URL: 'amqp://rabbitmq', INTERNAL_SERVICE_TOKEN: 'x'.repeat(32) })
      .rabbitmqUrl,
    'amqp://rabbitmq'
  );
});
