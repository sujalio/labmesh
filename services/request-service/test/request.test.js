import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { verifyAccessToken } from '../src/utils/jwt.js';
import { AppError } from '../src/utils/app-error.js';

const secret = 'request-http-test-secret-with-32-characters';
const ownerId = '507f1f77bcf86cd799439011';
const otherId = '507f1f77bcf86cd799439012';
const adminId = '507f1f77bcf86cd799439013';
const idPattern = /^[a-f0-9]{24}$/;

function token(role = 'user', userId = ownerId, options = {}) {
  return jwt.sign({ email: `${userId}@example.test`, role, ...options.payload }, secret, {
    algorithm: 'HS256',
    issuer: 'labmesh-auth',
    subject: userId,
    expiresIn: options.expiresIn || '15m',
  });
}

function bearer(role = 'user', userId = ownerId) {
  return `Bearer ${token(role, userId)}`;
}

function createStubRepository() {
  const records = new Map();
  let serial = 1;
  return {
    records,
    async create(data) {
      const now = new Date().toISOString();
      const value = {
        id: serial.toString(16).padStart(24, '0'),
        ...data,
        createdAt: now,
        updatedAt: now,
      };
      serial += 1;
      records.set(value.id, value);
      return value;
    },
    async findAll({ userId, requestType, status, limit, offset }) {
      const filtered = [...records.values()].filter(
        (value) =>
          (userId === undefined || value.userId === userId) &&
          (requestType === undefined || value.requestType === requestType) &&
          (status === undefined || value.status === status)
      );
      return {
        requests: filtered.slice(offset, offset + limit),
        total: filtered.length,
        limit,
        offset,
      };
    },
    async findById(id) {
      return idPattern.test(id) ? records.get(id) || null : null;
    },
    async updateById(id, patch) {
      const value = records.get(id);
      if (!idPattern.test(id) || !value) return null;
      const updated = { ...value, ...patch, updatedAt: new Date().toISOString() };
      records.set(id, updated);
      return updated;
    },
    async deleteById(id) {
      return idPattern.test(id) && records.delete(id);
    },
  };
}

function fixture(schedulerClient, eventPublisher) {
  const repository = createStubRepository();
  return {
    app: createApp({
      jwtSecret: secret,
      requestRepository: repository,
      schedulerClient,
      eventPublisher,
    }),
    repository,
  };
}

it('schedules through the injected scheduler and handles authorization, conflict, missing IDs, and outage', async () => {
  const calls = [];
  const client = {
    async createReservation(input) {
      calls.push(input);
      return { id: 'reservation-1' };
    },
  };
  const { app } = fixture(client);
  const created = await create(app);
  const id = created.body.data.request.id;
  const path = `/${id}/schedule`;
  const body = { resourceId: 'resource-1' };
  assert.equal(
    (await request(app).post(path).set('Authorization', bearer()).send(body)).status,
    403
  );
  const scheduled = await request(app)
    .post(path)
    .set('Authorization', bearer('admin', adminId))
    .send(body);
  assert.equal(scheduled.status, 200);
  assert.equal(scheduled.body.data.request.status, 'SCHEDULED');
  assert.equal(scheduled.body.data.request.reservationId, 'reservation-1');
  assert.equal(calls[0].payload.userId, ownerId);
  assert.equal(calls[0].payload.requestId, id);
  assert.ok(calls[0].token);
  assert.equal(
    (await request(app).post(path).set('Authorization', bearer('admin', adminId)).send(body))
      .status,
    409
  );
  assert.equal(
    (
      await request(app)
        .post('/507f1f77bcf86cd799439014/schedule')
        .set('Authorization', bearer('admin', adminId))
        .send(body)
    ).status,
    404
  );
  const second = await create(app);
  client.createReservation = async () => {
    throw new AppError('RESERVATION_CONFLICT', 'conflict', 409);
  };
  assert.equal(
    (
      await request(app)
        .post(`/${second.body.data.request.id}/schedule`)
        .set('Authorization', bearer('admin', adminId))
        .send(body)
    ).status,
    409
  );
  client.createReservation = async () => {
    throw new AppError('SCHEDULER_UNAVAILABLE', 'offline', 502);
  };
  assert.equal(
    (
      await request(app)
        .post(`/${second.body.data.request.id}/schedule`)
        .set('Authorization', bearer('admin', adminId))
        .send(body)
    ).status,
    502
  );
});

const input = {
  requestType: 'JOB',
  requiredCapabilities: [' cuda ', 'cuda'],
  requestedStart: '2030-01-01T10:00:00.000Z',
  requestedEnd: '2030-01-01T11:00:00.000Z',
};

async function create(app, userId = ownerId, extra = {}) {
  return request(app)
    .post('/')
    .set('Authorization', bearer('user', userId))
    .send({ ...input, ...extra });
}

describe('Request JWT verification', () => {
  it('accepts Auth Service access claims', () => {
    assert.deepEqual(verifyAccessToken(token('admin', adminId), { secret }), {
      userId: adminId,
      email: `${adminId}@example.test`,
      role: 'admin',
      jti: null,
    });
  });

  it('rejects tampered, expired, wrong-secret, and refresh tokens', () => {
    assert.throws(() => verifyAccessToken(`${token()}x`, { secret }), /Invalid token/);
    assert.throws(() => verifyAccessToken(token(), { secret: 'wrong' }), /Invalid token/);
    assert.throws(
      () => verifyAccessToken(token('user', ownerId, { expiresIn: '-1s' }), { secret }),
      (error) => error.code === 'TOKEN_EXPIRED'
    );
    assert.throws(
      () => verifyAccessToken(token('user', ownerId, { payload: { type: 'refresh' } }), { secret }),
      (error) => error.code === 'INVALID_TOKEN'
    );
  });
});

describe('Request HTTP API', () => {
  it('publishes submitted, scheduled, rejected, and cancelled lifecycle events', async () => {
    const events = [];
    const schedulerClient = { createReservation: async () => ({ id: 'reservation-event-test' }) };
    const { app } = fixture(schedulerClient, { publish: async (...event) => events.push(event) });
    const submitted = await create(app);
    const scheduledId = submitted.body.data.request.id;
    await request(app)
      .post(`/${scheduledId}/schedule`)
      .set('Authorization', bearer('admin', adminId))
      .send({ resourceId: 'resource-event-test' });
    const rejected = await create(app);
    await request(app)
      .patch(`/${rejected.body.data.request.id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'REJECTED', rejectionReason: 'verification' });
    const cancelled = await create(app);
    await request(app)
      .patch(`/${cancelled.body.data.request.id}`)
      .set('Authorization', bearer('user', ownerId))
      .send({ status: 'CANCELLED' });
    assert.deepEqual(
      events.map(([type]) => type),
      [
        'REQUEST_SUBMITTED',
        'REQUEST_SCHEDULED',
        'REQUEST_SUBMITTED',
        'REQUEST_REJECTED',
        'REQUEST_SUBMITTED',
        'REQUEST_CANCELLED',
      ]
    );
    assert.equal(events[0][1].userId, ownerId);
    assert.equal(events[1][1].reservationId, 'reservation-event-test');
    assert.equal(events[3][1].rejectionReason, 'verification');
  });

  it('requires authentication on every CRUD endpoint', async () => {
    const { app } = fixture();
    const calls = [
      request(app).post('/').send(input),
      request(app).get('/'),
      request(app).get('/507f1f77bcf86cd799439014'),
      request(app).patch('/507f1f77bcf86cd799439014').send({ status: 'CANCELLED' }),
      request(app).delete('/507f1f77bcf86cd799439014'),
    ];
    for (const call of calls) {
      const response = await call;
      assert.equal(response.status, 401);
      assert.equal(response.body.error.code, 'UNAUTHORIZED');
    }
  });

  it('rejects malformed, invalid, and expired bearer tokens', async () => {
    const { app } = fixture();
    for (const header of [
      'Basic abc',
      'Bearer bad',
      `Bearer ${token('user', ownerId, { expiresIn: '-1s' })}`,
    ]) {
      const response = await request(app).get('/').set('Authorization', header);
      assert.equal(response.status, 401);
    }
  });

  it('creates a submitted request using the token owner rather than client-controlled fields', async () => {
    const { app } = fixture();
    const response = await create(app, ownerId, {
      userId: otherId,
      status: 'SCHEDULED',
      reservationId: 'spoofed',
      rejectionReason: 'spoofed',
    });
    assert.equal(response.status, 201);
    assert.equal(response.body.status, 'ok');
    assert.match(response.body.data.request.id, idPattern);
    assert.equal(response.body.data.request.userId, ownerId);
    assert.equal(response.body.data.request.status, 'SUBMITTED');
    assert.deepEqual(response.body.data.request.requiredCapabilities, ['cuda']);
    assert.equal(response.body.data.request.reservationId, null);
    assert.equal(response.body.data.request.rejectionReason, null);
    assert.ok(response.body.data.request.createdAt);
  });

  it('rejects invalid create payloads, malformed JSON, and oversized JSON', async () => {
    const { app } = fixture();
    const invalid = [
      { ...input, requestType: 'OTHER' },
      { ...input, requestedEnd: input.requestedStart },
      { ...input, requestedStart: 'not-a-date' },
      { ...input, requiredCapabilities: [''] },
      { ...input, requiredCapabilities: Array(51).fill('cuda') },
      { ...input, requiredCapabilities: ['x'.repeat(65)] },
    ];
    for (const body of invalid) {
      const response = await create(app, ownerId, body);
      assert.equal(response.status, 400);
      assert.equal(response.body.error.code, 'VALIDATION_ERROR');
    }
    const malformed = await request(app)
      .post('/')
      .set('Authorization', bearer())
      .set('Content-Type', 'application/json')
      .send('{broken');
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error.code, 'INVALID_JSON');
    const oversized = await create(app, ownerId, { extra: 'x'.repeat(17000) });
    assert.equal(oversized.status, 413);
    assert.equal(oversized.body.error.code, 'PAYLOAD_TOO_LARGE');
  });

  it('scopes the user list and lets admins see or filter all requests', async () => {
    const { app } = fixture();
    const mine = await create(app);
    const theirs = await create(app, otherId, { requestType: 'RESERVATION' });
    assert.equal(mine.status, 201);
    assert.equal(theirs.status, 201);
    const userList = await request(app)
      .get(`/?userId=${otherId}`)
      .set('Authorization', bearer('user', ownerId));
    assert.equal(userList.status, 200);
    assert.equal(userList.body.data.total, 1);
    assert.equal(userList.body.data.requests[0].userId, ownerId);
    const adminList = await request(app).get('/').set('Authorization', bearer('admin', adminId));
    assert.equal(adminList.status, 200);
    assert.equal(adminList.body.data.total, 2);
    const filtered = await request(app)
      .get(`/?userId=${otherId}&requestType=RESERVATION&status=SUBMITTED&limit=1&offset=0`)
      .set('Authorization', bearer('admin', adminId));
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.data.total, 1);
    assert.equal(filtered.body.data.requests[0].userId, otherId);
    for (const query of [
      'status=BAD',
      'requestType=BAD',
      'userId=%20',
      'limit=0',
      'limit=101',
      'offset=-1',
    ]) {
      const invalid = await request(app).get(`/?${query}`).set('Authorization', bearer());
      assert.equal(invalid.status, 400);
      assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
    }
  });

  it('allows owner and admin reads, denies other users, and handles missing IDs', async () => {
    const { app } = fixture();
    const created = await create(app);
    const id = created.body.data.request.id;
    for (const header of [bearer('user', ownerId), bearer('admin', adminId)]) {
      const response = await request(app).get(`/${id}`).set('Authorization', header);
      assert.equal(response.status, 200);
      assert.equal(response.body.data.request.id, id);
    }
    const other = await request(app).get(`/${id}`).set('Authorization', bearer('user', otherId));
    assert.equal(other.status, 403);
    assert.equal(other.body.error.code, 'FORBIDDEN');
    for (const missingId of ['invalid', '507f1f77bcf86cd799439014']) {
      const missing = await request(app).get(`/${missingId}`).set('Authorization', bearer());
      assert.equal(missing.status, 404);
      assert.equal(missing.body.error.code, 'REQUEST_NOT_FOUND');
    }
  });

  it('lets an owner edit a submitted request or cancel it, but denies approval and cross-user edits', async () => {
    const { app } = fixture();
    const created = await create(app);
    const id = created.body.data.request.id;
    const other = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer('user', otherId))
      .send({ status: 'CANCELLED' });
    assert.equal(other.status, 403);
    const edited = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer())
      .send({ requiredCapabilities: [' gpu ', 'gpu'] });
    assert.equal(edited.status, 200);
    assert.deepEqual(edited.body.data.request.requiredCapabilities, ['gpu']);
    for (const patch of [
      { status: 'SCHEDULED' },
      { reservationId: 'not-allowed' },
      { userId: otherId },
    ]) {
      const denied = await request(app).patch(`/${id}`).set('Authorization', bearer()).send(patch);
      assert.equal(denied.status, patch.userId ? 400 : 403);
    }
    const invalidDates = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer())
      .send({ requestedStart: '2030-01-01T12:00:00.000Z' });
    assert.equal(invalidDates.status, 400);
    const cancelled = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer())
      .send({ status: 'CANCELLED' });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.request.status, 'CANCELLED');
    const terminal = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer())
      .send({ requiredCapabilities: ['cpu'] });
    assert.equal(terminal.status, 409);
    assert.equal(terminal.body.error.code, 'INVALID_STATUS_TRANSITION');
  });

  it('lets an admin review status, requires rejection reasons, and locks terminal requests', async () => {
    const { app } = fixture();
    const created = await create(app);
    const id = created.body.data.request.id;
    const pending = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'PENDING_SCHEDULING' });
    assert.equal(pending.status, 200);
    const ownerEdit = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer())
      .send({ requiredCapabilities: ['cpu'] });
    assert.equal(ownerEdit.status, 403);
    const missingReason = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'REJECTED' });
    assert.equal(missingReason.status, 400);
    assert.equal(missingReason.body.error.code, 'REJECTION_REASON_REQUIRED');
    const rejected = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'REJECTED', rejectionReason: 'No capacity' });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.data.request.status, 'REJECTED');
    const terminal = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'SCHEDULED' });
    assert.equal(terminal.status, 409);
    assert.equal(terminal.body.error.code, 'INVALID_STATUS_TRANSITION');
  });

  it('lets an admin schedule and rejects edits after scheduling', async () => {
    const { app } = fixture();
    const created = await create(app);
    const id = created.body.data.request.id;
    const scheduled = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'SCHEDULED', reservationId: 'smoke-res-01' });
    assert.equal(scheduled.status, 200);
    assert.equal(scheduled.body.data.request.status, 'SCHEDULED');
    assert.equal(scheduled.body.data.request.reservationId, 'smoke-res-01');
    const edit = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ requiredCapabilities: ['cpu'] });
    assert.equal(edit.status, 409);
  });

  it('enforces owner deletion states and lets admins delete any request', async () => {
    const { app } = fixture();
    const submitted = await create(app);
    const submittedId = submitted.body.data.request.id;
    const other = await request(app)
      .delete(`/${submittedId}`)
      .set('Authorization', bearer('user', otherId));
    assert.equal(other.status, 403);
    const deleted = await request(app).delete(`/${submittedId}`).set('Authorization', bearer());
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body.data, { deleted: true, id: submittedId });
    const gone = await request(app).delete(`/${submittedId}`).set('Authorization', bearer());
    assert.equal(gone.status, 404);

    const cancelled = await create(app);
    const cancelledId = cancelled.body.data.request.id;
    await request(app)
      .patch(`/${cancelledId}`)
      .set('Authorization', bearer())
      .send({ status: 'CANCELLED' });
    assert.equal(
      (await request(app).delete(`/${cancelledId}`).set('Authorization', bearer())).status,
      200
    );

    const scheduled = await create(app);
    const scheduledId = scheduled.body.data.request.id;
    await request(app)
      .patch(`/${scheduledId}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'SCHEDULED' });
    const ownerDelete = await request(app).delete(`/${scheduledId}`).set('Authorization', bearer());
    assert.equal(ownerDelete.status, 409);
    assert.equal(ownerDelete.body.error.code, 'INVALID_DELETE_STATE');
    const adminDelete = await request(app)
      .delete(`/${scheduledId}`)
      .set('Authorization', bearer('admin', adminId));
    assert.equal(adminDelete.status, 200);
  });
});
