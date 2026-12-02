import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import app from '../src/app.js';

describe('Execution Worker HTTP API', () => {
  it('keeps liveness and readiness healthy', async () => {
    assert.equal((await request(app).get('/health/live')).status, 200);
    assert.equal((await request(app).get('/health/ready')).status, 200);
  });
  it('runs a bounded task and lists accepted parameter keys', async () => {
    const response = await request(app)
      .post('/run')
      .send({
        jobId: 'job-1',
        attemptId: 'attempt-1',
        jobType: 'sim-benchmark',
        parameters: { epochs: 2 },
        durationMs: 1,
      });
    assert.equal(response.status, 200);
    assert.equal(response.body.status, 'SUCCEEDED');
    assert.equal(response.body.jobId, 'job-1');
    assert.deepEqual(response.body.output.acceptedKeys, ['epochs']);
    assert.equal(response.body.output.summary, 'Executed sim-benchmark');
    assert.ok(response.body.executedAt);
  });
  it('returns a task failure as a bounded result', async () => {
    const response = await request(app)
      .post('/run')
      .send({ jobType: 'sim-benchmark', simulateFailure: true, durationMs: 0 });
    assert.equal(response.status, 200);
    assert.equal(response.body.status, 'FAILED');
    assert.equal(response.body.error, 'Simulated task failure');
  });
  it('clamps duration to zero or 500 milliseconds', async () => {
    const low = await request(app).post('/run').send({ jobType: 'task', durationMs: -20 });
    assert.equal(low.body.durationMs, 0);
    const high = await request(app).post('/run').send({ jobType: 'task', durationMs: 501 });
    assert.equal(high.status, 200);
    assert.equal(high.body.durationMs, 500);
  });
  it('rejects invalid input and malformed JSON', async () => {
    for (const body of [
      {},
      { jobType: '' },
      { jobType: 'task', parameters: [] },
      { jobType: 'task', simulateFailure: 'yes' },
      { jobType: 'task', durationMs: '3' },
    ]) {
      const response = await request(app).post('/run').send(body);
      assert.equal(response.status, 400);
      assert.equal(response.body.error, 'VALIDATION_ERROR');
    }
    const malformed = await request(app)
      .post('/run')
      .set('Content-Type', 'application/json')
      .send('{broken');
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error, 'VALIDATION_ERROR');
  });
});
