import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { verifyAccessToken } from '../src/utils/jwt.js';
import { AppError } from '../src/utils/app-error.js';
const secret = 'job-http-test-secret-with-32-characters';
const internalToken = 'unit-test-internal-service-token-32chars';
const ownerId = '507f1f77bcf86cd799439011',
  otherId = '507f1f77bcf86cd799439012',
  adminId = '507f1f77bcf86cd799439013';
const idPattern = /^[a-f0-9]{24}$/;
function token(role = 'user', id = ownerId, opts = {}) {
  return jwt.sign({ email: `${id}@example.test`, role, ...opts.payload }, secret, {
    algorithm: 'HS256',
    issuer: 'labmesh-auth',
    subject: id,
    expiresIn: opts.expiresIn || '15m',
  });
}
const bearer = (role = 'user', id = ownerId) => `Bearer ${token(role, id)}`;
function stubRepository() {
  const rows = new Map();
  let serial = 1;
  return {
    rows,
    async create(data) {
      const now = new Date().toISOString(),
        row = {
          id: (serial++).toString(16).padStart(24, '0'),
          ...data,
          createdAt: now,
          updatedAt: now,
        };
      rows.set(row.id, row);
      return row;
    },
    async findAll({ userId, reservationId, status, limit, offset }) {
      const found = [...rows.values()].filter(
        (x) =>
          (userId === undefined || x.userId === userId) &&
          (reservationId === undefined || x.reservationId === reservationId) &&
          (status === undefined || x.status === status)
      );
      return { jobs: found.slice(offset, offset + limit), total: found.length, limit, offset };
    },
    async findById(id) {
      return idPattern.test(id) ? rows.get(id) || null : null;
    },
    async updateById(id, patch) {
      const row = rows.get(id);
      if (!row) return null;
      const next = { ...row, ...patch, updatedAt: new Date().toISOString() };
      rows.set(id, next);
      return next;
    },
    async deleteById(id) {
      return idPattern.test(id) && rows.delete(id);
    },
  };
}
function fixture(workerClient, eventPublisher, jobQueue) {
  const repository = stubRepository();
  return {
    app: createApp({
      jwtSecret: secret,
      jobRepository: repository,
      workerClient,
      eventPublisher,
      jobQueue,
      internalServiceToken: internalToken,
    }),
    repository,
  };
}

it('dispatches to worker, persists success or failure, and enforces admin and status guards', async () => {
  const calls = [];
  const client = {
    async runTask({ payload }) {
      calls.push(payload);
      return { status: 'SUCCEEDED', ...payload };
    },
  };
  const { app, repository } = fixture(client);
  const first = await create(app);
  const id = first.body.data.job.id;
  const path = `/jobs/${id}/dispatch`;
  assert.equal((await request(app).post(path).set('Authorization', bearer()).send({})).status, 403);
  const done = await request(app)
    .post(path)
    .set('Authorization', bearer('admin', adminId))
    .send({ durationMs: 15 });
  assert.equal(done.status, 200);
  assert.equal(done.body.data.job.status, 'COMPLETED');
  assert.equal(done.body.data.job.attemptCount, 1);
  assert.equal(done.body.data.execution.status, 'SUCCEEDED');
  assert.equal(calls[0].durationMs, 15);
  assert.equal(
    (await request(app).post(path).set('Authorization', bearer('admin', adminId)).send({})).status,
    409
  );
  const second = await create(app);
  client.runTask = async () => ({ status: 'FAILED' });
  const failed = await request(app)
    .post(`/jobs/${second.body.data.job.id}/dispatch`)
    .set('Authorization', bearer('admin', adminId))
    .send({});
  assert.equal(failed.status, 200);
  assert.equal(failed.body.data.job.status, 'FAILED');
  const third = await create(app);
  client.runTask = async () => {
    throw new AppError('WORKER_UNAVAILABLE', 'offline', 502);
  };
  const outage = await request(app)
    .post(`/jobs/${third.body.data.job.id}/dispatch`)
    .set('Authorization', bearer('admin', adminId))
    .send({});
  assert.equal(outage.status, 502);
  assert.equal((await repository.findById(third.body.data.job.id)).status, 'FAILED');
});

it('publishes submitted, queued, completed, and cancelled lifecycle events', async () => {
  const events = [];
  const workerClient = {
    runTask: async ({ payload }) => ({
      status: payload.parameters.fail ? 'FAILED' : 'SUCCEEDED',
      ...payload,
    }),
  };
  const { app } = fixture(workerClient, { publish: async (...event) => events.push(event) });
  const created = await create(app);
  const id = created.body.data.job.id;
  await patch(app, id, { status: 'QUEUED' });
  const done = await request(app)
    .post(`/jobs/${id}/dispatch`)
    .set('Authorization', bearer('admin', adminId))
    .send({ durationMs: 0 });
  assert.equal(done.body.data.job.status, 'COMPLETED');
  const cancelled = await create(app);
  await patch(app, cancelled.body.data.job.id, { status: 'CANCELLED' }, 'user', ownerId);
  const failed = await create(app, ownerId, { parameters: { fail: true } });
  const failedDispatch = await request(app)
    .post(`/jobs/${failed.body.data.job.id}/dispatch`)
    .set('Authorization', bearer('admin', adminId))
    .send({ durationMs: 0 });
  assert.equal(failedDispatch.body.data.job.status, 'FAILED');
  assert.deepEqual(
    events.map(([type]) => type),
    [
      'JOB_SUBMITTED',
      'JOB_QUEUED',
      'JOB_COMPLETED',
      'JOB_SUBMITTED',
      'JOB_CANCELLED',
      'JOB_SUBMITTED',
      'JOB_FAILED',
    ]
  );
  assert.equal(events[0][1].entityType, 'job');
  assert.equal(events[0][1].userId, ownerId);
  assert.equal(events[2][1].attemptCount, 1);
});
const input = {
  reservationId: 'res-1',
  jobType: 'sim-benchmark',
  parameters: { epochs: 2 },
  retrySafe: true,
};
async function create(app, id = ownerId, extra = {}) {
  return request(app)
    .post('/jobs')
    .set('Authorization', bearer('user', id))
    .send({ ...input, ...extra });
}
async function patch(app, id, body, role = 'admin', actor = adminId) {
  return request(app).patch(`/jobs/${id}`).set('Authorization', bearer(role, actor)).send(body);
}

it('enqueues jobs to execute or retry with admin authorization and maps queue failures', async () => {
  const calls = [];
  const jobQueue = {
    publishExecuteJob: async (payload) => calls.push(['job.execute', payload]),
    publishRetryJob: async (payload) => calls.push(['job.retry', payload]),
  };
  const { app, repository } = fixture(undefined, undefined, jobQueue);
  const created = await create(app);
  const id = created.body.data.job.id;
  assert.equal(
    (await request(app).post(`/jobs/${id}/enqueue`).set('Authorization', bearer('user')).send({}))
      .status,
    403
  );
  const queued = await request(app)
    .post(`/jobs/${id}/enqueue`)
    .set('Authorization', bearer('admin', adminId))
    .send({ durationMs: 12 });
  assert.equal(queued.status, 202);
  assert.equal(queued.body.data.routingKey, 'job.execute');
  assert.equal(calls[0][0], 'job.execute');
  const retryJob = await create(app);
  const retryId = retryJob.body.data.job.id;
  repository.rows.get(retryId).status = 'FAILED';
  repository.rows.get(retryId).retrySafe = false;
  const retried = await request(app)
    .post(`/jobs/${retryId}/enqueue`)
    .set('Authorization', bearer('admin', adminId))
    .send({});
  assert.equal(retried.status, 409);
  repository.rows.get(retryId).retrySafe = true;
  const retryResponse = await request(app)
    .post(`/jobs/${retryId}/enqueue`)
    .set('Authorization', bearer('admin', adminId))
    .send({});
  assert.equal(retryResponse.status, 202);
  assert.equal(retryResponse.body.data.routingKey, 'job.retry');
  const done = await create(app);
  repository.rows.get(done.body.data.job.id).status = 'COMPLETED';
  assert.equal(
    (
      await request(app)
        .post(`/jobs/${done.body.data.job.id}/enqueue`)
        .set('Authorization', bearer('admin', adminId))
        .send({})
    ).status,
    409
  );
  const unavailable = fixture(undefined, undefined, {
    publishExecuteJob: async () => {
      throw new Error('offline');
    },
  });
  const unqueued = await create(unavailable.app);
  assert.equal(
    (
      await request(unavailable.app)
        .post(`/jobs/${unqueued.body.data.job.id}/enqueue`)
        .set('Authorization', bearer('admin', adminId))
        .send({})
    ).status,
    503
  );
});

it('protects internal callbacks and transitions queued jobs through completion or failure', async () => {
  const events = [];
  const { app, repository } = fixture(
    undefined,
    { publish: async (...event) => events.push(event) },
    {}
  );
  const created = await create(app);
  const id = created.body.data.job.id;
  await repository.updateById(id, { status: 'QUEUED' });
  for (const tokenValue of [undefined, 'wrong-token']) {
    const response = await request(app)
      .post(`/internal/jobs/${id}/start`)
      .set(tokenValue ? 'X-Internal-Service-Token' : 'x-unused', tokenValue || '')
      .send({});
    assert.equal(response.status, 401);
  }
  const started = await request(app)
    .post(`/internal/jobs/${id}/start`)
    .set('X-Internal-Service-Token', internalToken)
    .send({});
  assert.equal(started.status, 200);
  const attemptId = started.body.data.job.currentAttemptId;
  const completed = await request(app)
    .post(`/internal/jobs/${id}/complete`)
    .set('X-Internal-Service-Token', internalToken)
    .send({ attemptId, status: 'SUCCEEDED' });
  assert.equal(completed.status, 200);
  assert.equal(completed.body.data.job.status, 'COMPLETED');
  const second = await create(app);
  await repository.updateById(second.body.data.job.id, { status: 'QUEUED' });
  const started2 = await request(app)
    .post(`/internal/jobs/${second.body.data.job.id}/start`)
    .set('X-Internal-Service-Token', internalToken)
    .send({});
  const failed = await request(app)
    .post(`/internal/jobs/${second.body.data.job.id}/complete`)
    .set('X-Internal-Service-Token', internalToken)
    .send({ attemptId: started2.body.data.job.currentAttemptId, status: 'FAILED' });
  assert.equal(failed.body.data.job.status, 'FAILED');
  assert.deepEqual(
    events.map(([type]) => type).filter((type) => ['JOB_COMPLETED', 'JOB_FAILED'].includes(type)),
    ['JOB_COMPLETED', 'JOB_FAILED']
  );
});

describe('Job JWT', () => {
  it('accepts access claims and rejects invalid and refresh tokens', () => {
    assert.deepEqual(verifyAccessToken(token('admin', adminId), { secret }), {
      userId: adminId,
      email: `${adminId}@example.test`,
      role: 'admin',
      jti: null,
    });
    assert.throws(() => verifyAccessToken(`${token()}x`, { secret }), /Invalid token/);
    assert.throws(() => verifyAccessToken(token(), { secret: 'wrong' }), /Invalid token/);
    assert.throws(
      () => verifyAccessToken(token('user', ownerId, { expiresIn: '-1s' }), { secret }),
      (e) => e.code === 'TOKEN_EXPIRED'
    );
    assert.throws(
      () => verifyAccessToken(token('user', ownerId, { payload: { type: 'refresh' } }), { secret }),
      (e) => e.code === 'INVALID_TOKEN'
    );
  });
});
describe('Job HTTP API', () => {
  it('requires authentication on every endpoint', async () => {
    const { app } = fixture();
    for (const call of [
      request(app).post('/jobs').send(input),
      request(app).get('/jobs'),
      request(app).get('/jobs/507f1f77bcf86cd799439014'),
      request(app).patch('/jobs/507f1f77bcf86cd799439014').send({ status: 'CANCELLED' }),
      request(app).delete('/jobs/507f1f77bcf86cd799439014'),
    ]) {
      const r = await call;
      assert.equal(r.status, 401);
      assert.equal(r.body.error.code, 'UNAUTHORIZED');
    }
  });
  it('creates a submitted job using token ownership and safe defaults', async () => {
    const { app } = fixture();
    const r = await create(app, ownerId, {
      userId: otherId,
      status: 'COMPLETED',
      attemptCount: 99,
      currentAttemptId: 'spoof',
    });
    assert.equal(r.status, 201);
    assert.match(r.body.data.job.id, idPattern);
    assert.equal(r.body.data.job.userId, ownerId);
    assert.equal(r.body.data.job.status, 'SUBMITTED');
    assert.equal(r.body.data.job.attemptCount, 0);
    assert.equal(r.body.data.job.currentAttemptId, null);
    assert.deepEqual(r.body.data.job.parameters, { epochs: 2 });
  });
  it('validates creation and malformed JSON', async () => {
    const { app } = fixture();
    for (const body of [
      { ...input, reservationId: '' },
      { ...input, jobType: ' ' },
      { ...input, parameters: [] },
      { ...input, retrySafe: 'yes' },
    ]) {
      const r = await create(app, ownerId, body);
      assert.equal(r.status, 400);
      assert.equal(r.body.error.code, 'VALIDATION_ERROR');
    }
    const malformed = await request(app)
      .post('/jobs')
      .set('Authorization', bearer())
      .set('Content-Type', 'application/json')
      .send('{broken');
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error.code, 'INVALID_JSON');
  });
  it('scopes owner lists, lets admins filter, and blocks cross-user reads', async () => {
    const { app } = fixture();
    const mine = await create(app),
      theirs = await create(app, otherId, { reservationId: 'res-2' });
    const id = mine.body.data.job.id;
    const owner = await request(app).get(`/jobs?userId=${otherId}`).set('Authorization', bearer());
    assert.equal(owner.status, 200);
    assert.equal(owner.body.data.total, 1);
    assert.equal(owner.body.data.jobs[0].userId, ownerId);
    const admin = await request(app)
      .get(`/jobs?userId=${otherId}&reservationId=res-2&status=SUBMITTED&limit=1`)
      .set('Authorization', bearer('admin', adminId));
    assert.equal(admin.status, 200);
    assert.equal(admin.body.data.total, 1);
    assert.equal(admin.body.data.jobs[0].id, theirs.body.data.job.id);
    assert.equal(
      (await request(app).get(`/jobs/${id}`).set('Authorization', bearer())).status,
      200
    );
    assert.equal(
      (await request(app).get(`/jobs/${id}`).set('Authorization', bearer('admin', adminId))).status,
      200
    );
    assert.equal(
      (await request(app).get(`/jobs/${id}`).set('Authorization', bearer('user', otherId))).status,
      403
    );
    assert.equal(
      (await request(app).get('/jobs/invalid').set('Authorization', bearer())).status,
      404
    );
    for (const q of ['status=BAD', 'limit=0', 'offset=-1', 'userId=%20'])
      assert.equal(
        (await request(app).get(`/jobs?${q}`).set('Authorization', bearer())).status,
        400
      );
  });
  it('lets owners edit submitted parameters or cancel submitted and queued jobs', async () => {
    const { app } = fixture();
    const made = await create(app),
      id = made.body.data.job.id;
    assert.equal(
      (await patch(app, id, { parameters: { epochs: 3 } }, 'user', ownerId)).status,
      200
    );
    assert.equal((await patch(app, id, { status: 'RUNNING' }, 'user', ownerId)).status, 403);
    assert.equal((await patch(app, id, { retrySafe: false }, 'user', ownerId)).status, 403);
    assert.equal((await patch(app, id, { status: 'CANCELLED' }, 'user', otherId)).status, 403);
    assert.equal((await patch(app, id, { status: 'QUEUED' })).status, 200);
    assert.equal(
      (await patch(app, id, { parameters: { epochs: 4 } }, 'user', ownerId)).status,
      403
    );
    const cancelled = await patch(app, id, { status: 'CANCELLED' }, 'user', ownerId);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.job.status, 'CANCELLED');
    assert.equal((await patch(app, id, { status: 'QUEUED' })).status, 409);
  });
  it('enforces admin lifecycle and increments attempts on RUNNING', async () => {
    const { app } = fixture();
    const made = await create(app),
      id = made.body.data.job.id;
    assert.equal((await patch(app, id, { status: 'RUNNING' })).status, 409);
    assert.equal((await patch(app, id, { status: 'QUEUED' })).status, 200);
    const running = await patch(app, id, { status: 'RUNNING' });
    assert.equal(running.status, 200);
    assert.equal(running.body.data.job.attemptCount, 1);
    assert.equal(running.body.data.job.currentAttemptId, 'attempt-1');
    const complete = await patch(app, id, { status: 'COMPLETED' });
    assert.equal(complete.status, 200);
    assert.equal(complete.body.data.job.currentAttemptId, null);
    const locked = await patch(app, id, { parameters: { epochs: 4 } });
    assert.equal(locked.status, 409);
    assert.equal(locked.body.error.code, 'INVALID_STATUS_TRANSITION');
  });
  it('gates retries by retrySafe and increments the next running attempt', async () => {
    const { app } = fixture();
    const safe = await create(app),
      safeId = safe.body.data.job.id;
    await patch(app, safeId, { status: 'QUEUED' });
    await patch(app, safeId, { status: 'RUNNING' });
    await patch(app, safeId, { status: 'FAILED' });
    assert.equal((await patch(app, safeId, { status: 'QUEUED' })).status, 200);
    const second = await patch(app, safeId, {
      status: 'RUNNING',
      currentAttemptId: 'custom-attempt',
    });
    assert.equal(second.status, 200);
    assert.equal(second.body.data.job.attemptCount, 2);
    assert.equal(second.body.data.job.currentAttemptId, 'custom-attempt');
    const unsafe = await create(app, otherId, { retrySafe: false }),
      unsafeId = unsafe.body.data.job.id;
    await patch(app, unsafeId, { status: 'QUEUED' });
    await patch(app, unsafeId, { status: 'RUNNING' });
    await patch(app, unsafeId, { status: 'UNCERTAIN' });
    const denied = await patch(app, unsafeId, { status: 'QUEUED' });
    assert.equal(denied.status, 409);
    assert.equal(denied.body.error.code, 'JOB_NOT_RETRY_SAFE');
    assert.equal(
      (await patch(app, unsafeId, { status: 'CANCELLED' }, 'user', otherId)).status,
      403
    );
  });
  it('enforces deletion states and missing IDs', async () => {
    const { app } = fixture();
    const mine = await create(app),
      id = mine.body.data.job.id;
    assert.equal(
      (await request(app).delete(`/jobs/${id}`).set('Authorization', bearer('user', otherId)))
        .status,
      403
    );
    const deleted = await request(app).delete(`/jobs/${id}`).set('Authorization', bearer());
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body.data, { deleted: true, id });
    assert.equal(
      (await request(app).delete(`/jobs/${id}`).set('Authorization', bearer())).status,
      404
    );
    const queued = await create(app),
      qid = queued.body.data.job.id;
    await patch(app, qid, { status: 'QUEUED' });
    const denied = await request(app).delete(`/jobs/${qid}`).set('Authorization', bearer());
    assert.equal(denied.status, 409);
    assert.equal(denied.body.error.code, 'INVALID_DELETE_STATE');
    assert.equal(
      (await request(app).delete(`/jobs/${qid}`).set('Authorization', bearer('admin', adminId)))
        .status,
      200
    );
    assert.equal(
      (await request(app).delete('/jobs/invalid').set('Authorization', bearer('admin', adminId)))
        .status,
      404
    );
  });
});
