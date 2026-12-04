import { test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createNotificationService } from '../src/services/notification.service.js';
const secret = 'test-jwt-secret-which-is-at-least-32-characters';
const token = (id, role = 'user') =>
  jwt.sign({ email: `${id}@test.local`, role, type: 'access' }, secret, {
    algorithm: 'HS256',
    issuer: 'labmesh-auth',
    subject: id,
    jwtid: 'id',
  });
test('notification routes enforce auth, ownership, admin writes, and event idempotency', async () => {
  const rows = [];
  const repo = {
    async create(d) {
      if (rows.some((x) => x.eventId === d.eventId && x.userId === d.userId)) {
        const e = Error();
        e.code = 11000;
        throw e;
      }
      const r = { id: String(rows.length + 1), ...d };
      rows.push(r);
      return r;
    },
    async findAll(f) {
      return {
        notifications: rows.filter((r) => !f.userId || r.userId === f.userId),
        total: rows.length,
        limit: f.limit,
        offset: f.offset,
      };
    },
    async findById(id) {
      return rows.find((r) => r.id === id) || null;
    },
    async updateById(id, p) {
      const r = rows.find((x) => x.id === id);
      Object.assign(r, p);
      return r;
    },
  };
  const service = createNotificationService({ notificationRepository: repo });
  const app = createApp({ jwtSecret: secret, notificationService: service });
  assert.equal((await request(app).get('/')).status, 401);
  assert.equal(
    (
      await request(app)
        .post('/')
        .set('Authorization', `Bearer ${token('u')}`)
        .send({})
    ).status,
    403
  );
  const made = await request(app)
    .post('/')
    .set('Authorization', `Bearer ${token('a', 'admin')}`)
    .send({ userId: 'u', eventId: 'e', eventType: 'USER_CREATED' });
  assert.equal(made.status, 201);
  assert.equal(
    (
      await request(app)
        .get('/')
        .set('Authorization', `Bearer ${token('u')}`)
    ).body.data.notifications.length,
    1
  );
  assert.equal(
    (
      await request(app)
        .get('/1')
        .set('Authorization', `Bearer ${token('v')}`)
    ).status,
    403
  );
  assert.equal(
    (
      await request(app)
        .patch('/1')
        .set('Authorization', `Bearer ${token('u')}`)
        .send({ deliveryStatus: 'FAILED' })
    ).status,
    403
  );
  assert.equal(
    (
      await request(app)
        .patch('/1')
        .set('Authorization', `Bearer ${token('u')}`)
        .send({ deliveryStatus: 'DELIVERED' })
    ).status,
    200
  );
  assert.deepEqual(
    await service.handleDomainEvent({ eventId: 'e', eventType: 'USER_CREATED', userId: 'u' }),
    { duplicate: true }
  );
  assert.deepEqual(await service.handleDomainEvent({ eventType: 'bad' }), { skipped: true });
});
