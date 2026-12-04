import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { verifyAccessToken } from '../src/utils/jwt.js';
import { AppError } from '../src/utils/app-error.js';

const secret = 'scheduler-http-test-secret-with-32-characters';
const ownerId = '507f1f77bcf86cd799439011';
const otherId = '507f1f77bcf86cd799439012';
const adminId = '507f1f77bcf86cd799439013';
const startTime = '2030-01-01T10:00:00.000Z';
const endTime = '2030-01-01T11:00:00.000Z';
const input = { requestId: 'req-1', resourceId: 'res-1', userId: ownerId, startTime, endTime };
const idPattern = /^[a-f0-9]{24}$/;
function token(role = 'user', id = ownerId, opts = {}) {
  return jwt.sign({ email: `${id}@example.test`, role, ...opts.payload }, secret, {
    algorithm: 'HS256',
    issuer: 'labmesh-auth',
    subject: id,
    expiresIn: opts.expiresIn || '15m',
  });
}
const bearer = (role, id) => `Bearer ${token(role, id)}`;
function stubRepository() {
  const rows = new Map();
  let serial = 1;
  return {
    rows,
    async create(data) {
      if ([...rows.values()].some((row) => row.requestId === data.requestId))
        throw Object.assign(new Error('duplicate'), { code: 11000 });
      const now = new Date().toISOString();
      const row = {
        id: (serial++).toString(16).padStart(24, '0'),
        ...data,
        createdAt: now,
        updatedAt: now,
      };
      rows.set(row.id, row);
      return row;
    },
    async findAll({ userId, resourceId, requestId, status, limit, offset }) {
      const found = [...rows.values()].filter(
        (row) =>
          (userId === undefined || row.userId === userId) &&
          (resourceId === undefined || row.resourceId === resourceId) &&
          (requestId === undefined || row.requestId === requestId) &&
          (status === undefined || row.status === status)
      );
      return {
        reservations: found.slice(offset, offset + limit),
        total: found.length,
        limit,
        offset,
      };
    },
    async findById(id) {
      return idPattern.test(id) ? rows.get(id) || null : null;
    },
    async findConflicting({ resourceId, startTime: start, endTime: end, excludeId }) {
      return [...rows.values()].filter(
        (row) =>
          row.id !== excludeId &&
          row.resourceId === resourceId &&
          ['CONFIRMED', 'ACTIVE'].includes(row.status) &&
          new Date(row.startTime) < new Date(end) &&
          new Date(row.endTime) > new Date(start)
      );
    },
    async updateById(id, patch) {
      const row = rows.get(id);
      if (!row) return null;
      const updated = { ...row, ...patch, updatedAt: new Date().toISOString() };
      rows.set(id, updated);
      return updated;
    },
    async deleteById(id) {
      return idPattern.test(id) && rows.delete(id);
    },
  };
}
function fixture(eventPublisher, resourceLock) {
  const repository = stubRepository();
  return {
    app: createApp({
      jwtSecret: secret,
      reservationRepository: repository,
      eventPublisher,
      resourceLock,
    }),
    repository,
  };
}
async function create(app, body = input) {
  return request(app)
    .post('/reservations')
    .set('Authorization', bearer('admin', adminId))
    .send(body);
}

describe('Scheduler JWT', () => {
  it('accepts Auth access claims and rejects refresh, tampered, and expired tokens', () => {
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

describe('Scheduler HTTP API', () => {
  it('locks reservation creation and time-window changes by resource and propagates lock conflicts', async () => {
    const lockedResources = [];
    const resourceLock = {
      async withResourceLock(resourceId, fn) {
        lockedResources.push(resourceId);
        return fn();
      },
    };
    const { app } = fixture(undefined, resourceLock);
    const created = await create(app);
    assert.equal(created.status, 201);
    const reservationId = created.body.data.reservation.id;
    const updated = await request(app)
      .patch(`/reservations/${reservationId}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ startTime: '2030-01-01T08:00:00.000Z' });
    assert.equal(updated.status, 200);
    assert.deepEqual(lockedResources, ['res-1', 'res-1']);

    const conflictLock = {
      async withResourceLock() {
        throw new AppError('RESOURCE_LOCK_CONFLICT', 'busy', 409);
      },
    };
    const blocked = await create(fixture(undefined, conflictLock).app);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'RESOURCE_LOCK_CONFLICT');
  });

  it('publishes confirmed, cancelled, and completed reservation events', async () => {
    const events = [];
    const { app } = fixture({ publish: async (...event) => events.push(event) });
    const created = await create(app);
    const id = created.body.data.reservation.id;
    await request(app)
      .patch(`/reservations/${id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'CANCELLED' });
    const second = await create(app, { ...input, requestId: 'req-2' });
    const secondId = second.body.data.reservation.id;
    await request(app)
      .patch(`/reservations/${secondId}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'ACTIVE' });
    await request(app)
      .patch(`/reservations/${secondId}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'COMPLETED' });
    assert.deepEqual(
      events.map(([type]) => type),
      [
        'RESERVATION_CONFIRMED',
        'RESERVATION_CANCELLED',
        'RESERVATION_CONFIRMED',
        'RESERVATION_COMPLETED',
      ]
    );
    assert.equal(events[0][1].entityType, 'reservation');
    assert.equal(events[0][1].actorUserId, adminId);
    assert.equal(events[0][1].requestId, 'req-1');
  });

  it('requires authentication for all endpoints', async () => {
    const { app } = fixture();
    for (const call of [
      request(app).post('/reservations').send(input),
      request(app).get('/reservations'),
      request(app).get('/reservations/507f1f77bcf86cd799439014'),
      request(app).patch('/reservations/507f1f77bcf86cd799439014').send({ status: 'CANCELLED' }),
      request(app).delete('/reservations/507f1f77bcf86cd799439014'),
    ]) {
      const res = await call;
      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    }
  });
  it('blocks standard users from creating or deleting', async () => {
    const { app } = fixture();
    const denied = await request(app)
      .post('/reservations')
      .set('Authorization', bearer('user', ownerId))
      .send(input);
    assert.equal(denied.status, 403);
    const made = await create(app);
    const deletion = await request(app)
      .delete(`/reservations/${made.body.data.reservation.id}`)
      .set('Authorization', bearer('user', ownerId));
    assert.equal(deletion.status, 403);
  });
  it('creates confirmed reservations and rejects duplicate request IDs', async () => {
    const { app } = fixture();
    const made = await create(app);
    assert.equal(made.status, 201);
    assert.equal(made.body.data.reservation.status, 'CONFIRMED');
    assert.match(made.body.data.reservation.id, idPattern);
    const dup = await create(app, { ...input, resourceId: 'res-2' });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'DUPLICATE_REQUEST_RESERVATION');
  });
  it('guards overlapping half-open intervals and ignores cancelled slots', async () => {
    const { app } = fixture();
    const first = await create(app);
    assert.equal(first.status, 201);
    const overlap = await create(app, {
      ...input,
      requestId: 'req-2',
      startTime: '2030-01-01T10:30:00.000Z',
      endTime: '2030-01-01T11:30:00.000Z',
    });
    assert.equal(overlap.status, 409);
    assert.equal(overlap.body.error.code, 'RESERVATION_CONFLICT');
    assert.equal(
      (
        await create(app, {
          ...input,
          requestId: 'req-3',
          startTime: endTime,
          endTime: '2030-01-01T12:00:00.000Z',
        })
      ).status,
      201
    );
    assert.equal(
      (await create(app, { ...input, requestId: 'req-4', resourceId: 'res-2' })).status,
      201
    );
    const id = first.body.data.reservation.id;
    assert.equal(
      (
        await request(app)
          .patch(`/reservations/${id}`)
          .set('Authorization', bearer('admin', adminId))
          .send({ status: 'CANCELLED' })
      ).status,
      200
    );
    assert.equal((await create(app, { ...input, requestId: 'req-5' })).status, 201);
  });
  it('validates creation payload and malformed JSON', async () => {
    const { app } = fixture();
    for (const body of [
      { ...input, endTime: startTime },
      { ...input, requestId: '' },
      { ...input, startTime: 'bad' },
      { resourceId: 'res-1' },
    ]) {
      const res = await create(app, body);
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    }
    const malformed = await request(app)
      .post('/reservations')
      .set('Authorization', bearer('admin', adminId))
      .set('Content-Type', 'application/json')
      .send('{broken');
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error.code, 'INVALID_JSON');
  });
  it('scopes lists and single reads to the owner while admins can filter', async () => {
    const { app } = fixture();
    const mine = await create(app);
    const theirs = await create(app, {
      ...input,
      requestId: 'req-2',
      resourceId: 'res-2',
      userId: otherId,
    });
    const owner = await request(app)
      .get(`/reservations?userId=${otherId}`)
      .set('Authorization', bearer('user', ownerId));
    assert.equal(owner.status, 200);
    assert.equal(owner.body.data.total, 1);
    assert.equal(owner.body.data.reservations[0].userId, ownerId);
    const admin = await request(app)
      .get(`/reservations?userId=${otherId}&status=CONFIRMED&limit=1&offset=0`)
      .set('Authorization', bearer('admin', adminId));
    assert.equal(admin.status, 200);
    assert.equal(admin.body.data.total, 1);
    assert.equal(admin.body.data.reservations[0].userId, otherId);
    assert.equal(
      (
        await request(app)
          .get(`/reservations/${mine.body.data.reservation.id}`)
          .set('Authorization', bearer('user', ownerId))
      ).status,
      200
    );
    assert.equal(
      (
        await request(app)
          .get(`/reservations/${theirs.body.data.reservation.id}`)
          .set('Authorization', bearer('user', ownerId))
      ).status,
      403
    );
    assert.equal(
      (
        await request(app)
          .get('/reservations/invalid')
          .set('Authorization', bearer('admin', adminId))
      ).status,
      404
    );
    for (const q of ['status=BAD', 'limit=0', 'offset=-1', 'resourceId=%20'])
      assert.equal(
        (
          await request(app)
            .get(`/reservations?${q}`)
            .set('Authorization', bearer('admin', adminId))
        ).status,
        400
      );
  });
  it('lets owners cancel only and enforces terminal immutability', async () => {
    const { app } = fixture();
    const made = await create(app);
    const id = made.body.data.reservation.id;
    for (const patch of [{ status: 'ACTIVE' }, { startTime: '2030-01-01T12:00:00.000Z' }])
      assert.equal(
        (
          await request(app)
            .patch(`/reservations/${id}`)
            .set('Authorization', bearer('user', ownerId))
            .send(patch)
        ).status,
        403
      );
    assert.equal(
      (
        await request(app)
          .patch(`/reservations/${id}`)
          .set('Authorization', bearer('user', otherId))
          .send({ status: 'CANCELLED' })
      ).status,
      403
    );
    const cancelled = await request(app)
      .patch(`/reservations/${id}`)
      .set('Authorization', bearer('user', ownerId))
      .send({ status: 'CANCELLED' });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.reservation.status, 'CANCELLED');
    const terminal = await request(app)
      .patch(`/reservations/${id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'ACTIVE' });
    assert.equal(terminal.status, 409);
    assert.equal(terminal.body.error.code, 'INVALID_STATUS_TRANSITION');
  });
  it('enforces admin lifecycle transitions and window conflicts', async () => {
    const { app } = fixture();
    const a = await create(app);
    const id = a.body.data.reservation.id;
    const direct = await request(app)
      .patch(`/reservations/${id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ status: 'COMPLETED' });
    assert.equal(direct.status, 409);
    const other = await create(app, {
      ...input,
      requestId: 'req-2',
      startTime: endTime,
      endTime: '2030-01-01T12:00:00.000Z',
    });
    assert.equal(other.status, 201);
    const clash = await request(app)
      .patch(`/reservations/${id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ endTime: '2030-01-01T11:30:00.000Z' });
    assert.equal(clash.status, 409);
    assert.equal(clash.body.error.code, 'RESERVATION_CONFLICT');
    const moved = await request(app)
      .patch(`/reservations/${id}`)
      .set('Authorization', bearer('admin', adminId))
      .send({ startTime: '2030-01-01T08:00:00.000Z' });
    assert.equal(moved.status, 200);
    assert.equal(
      (
        await request(app)
          .patch(`/reservations/${id}`)
          .set('Authorization', bearer('admin', adminId))
          .send({ status: 'ACTIVE' })
      ).status,
      200
    );
    assert.equal(
      (
        await request(app)
          .patch(`/reservations/${id}`)
          .set('Authorization', bearer('admin', adminId))
          .send({ endTime: '2030-01-01T12:00:00.000Z' })
      ).status,
      409
    );
    assert.equal(
      (
        await request(app)
          .patch(`/reservations/${id}`)
          .set('Authorization', bearer('admin', adminId))
          .send({ status: 'COMPLETED' })
      ).status,
      200
    );
    assert.equal(
      (
        await request(app)
          .patch(`/reservations/${id}`)
          .set('Authorization', bearer('admin', adminId))
          .send({ status: 'CANCELLED' })
      ).status,
      409
    );
  });
  it('allows admin deletion and returns 404 after deletion or for invalid IDs', async () => {
    const { app } = fixture();
    const made = await create(app);
    const id = made.body.data.reservation.id;
    const deleted = await request(app)
      .delete(`/reservations/${id}`)
      .set('Authorization', bearer('admin', adminId));
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body.data, { deleted: true, id });
    assert.equal(
      (
        await request(app)
          .delete(`/reservations/${id}`)
          .set('Authorization', bearer('admin', adminId))
      ).status,
      404
    );
    assert.equal(
      (
        await request(app)
          .delete('/reservations/invalid')
          .set('Authorization', bearer('admin', adminId))
      ).status,
      404
    );
  });
});
