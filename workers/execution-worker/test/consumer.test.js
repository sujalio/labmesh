import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { it } from 'node:test';
import { createTaskMessageHandler } from '../src/infra/rabbitmq.consumer.js';

const message = (value) => ({ content: Buffer.from(value) });

it('starts, executes, completes, and acknowledges a valid task', async () => {
  const calls = [];
  const handler = createTaskMessageHandler({
    executeTask: async (task) => ({ status: 'SUCCEEDED', ...task }),
    jobServiceClient: {
      startJob: async (id) => {
        calls.push(['start', id]);
        return { data: { job: { currentAttemptId: 'attempt-1' } } };
      },
      completeJob: async (id, payload) => calls.push(['complete', id, payload]),
    },
  });
  assert.deepEqual(await handler(message(JSON.stringify({ jobId: 'j1', jobType: 'smoke' }))), {
    action: 'ack',
  });
  assert.deepEqual(
    calls.map((x) => x[0]),
    ['start', 'complete']
  );
});

it('reports simulated failure and acknowledges it', async () => {
  let completion;
  const handler = createTaskMessageHandler({
    executeTask: async (task) => ({
      status: task.simulateFailure ? 'FAILED' : 'SUCCEEDED',
      error: 'simulated',
    }),
    jobServiceClient: {
      startJob: async () => ({ job: { currentAttemptId: 'attempt-1' } }),
      completeJob: async (_id, payload) => {
        completion = payload;
      },
    },
  });
  assert.deepEqual(
    await handler(
      message(JSON.stringify({ jobId: 'j1', jobType: 'smoke', simulateFailure: true }))
    ),
    { action: 'ack' }
  );
  assert.equal(completion.status, 'FAILED');
});

it('nacks malformed and incomplete payloads without callbacks', async () => {
  let calls = 0;
  const client = { startJob: async () => calls++, completeJob: async () => calls++ };
  const handler = createTaskMessageHandler({
    executeTask: async () => ({ status: 'SUCCEEDED' }),
    jobServiceClient: client,
  });
  assert.equal((await handler(message('{'))).action, 'nack_dlq');
  assert.equal((await handler(message(JSON.stringify({ jobId: 'j1' })))).action, 'nack_dlq');
  assert.equal(calls, 0);
});

it('nacks callback failures without throwing', async () => {
  const handler = createTaskMessageHandler({
    executeTask: async () => ({ status: 'SUCCEEDED' }),
    jobServiceClient: {
      startJob: async () => {
        throw new Error('offline');
      },
      completeJob: async () => {},
    },
  });
  assert.equal(
    (await handler(message(JSON.stringify({ jobId: 'j1', jobType: 'smoke' })))).action,
    'nack_dlq'
  );
});
