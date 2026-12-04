import { test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createAuditService } from '../src/services/audit.service.js';
const secret = 'test-jwt-secret-which-is-at-least-32-characters';
const token = (id, role = 'user') =>
  jwt.sign({ email: `${id}@test.local`, role, type: 'access' }, secret, {
    algorithm: 'HS256',
    issuer: 'labmesh-auth',
    subject: id,
    jwtid: 'id',
  });
test('audit routes are admin-only and append-only; event ingestion is idempotent', async () => {
  const rows = [];
  const repo = {
    async create(d) {
      if (rows.some((x) => x.eventId === d.eventId)) {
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
        auditLogs: rows.filter((x) => !f.eventType || x.eventType === f.eventType),
        total: rows.length,
        limit: f.limit,
        offset: f.offset,
      };
    },
    async findById(id) {
      return rows.find((x) => x.id === id) || null;
    },
  };
  const service = createAuditService({ auditRepository: repo });
  const app = createApp({ jwtSecret: secret, auditService: service });
  assert.equal((await request(app).get('/')).status, 401);
  const user = `Bearer ${token('u')}`,
    admin = `Bearer ${token('a', 'admin')}`;
  assert.equal((await request(app).get('/').set('Authorization', user)).status, 403);
  assert.equal((await request(app).post('/').set('Authorization', user).send({})).status, 403);
  assert.equal(
    (
      await request(app)
        .post('/')
        .set('Authorization', admin)
        .send({ eventId: 'e', eventType: 'USER_CREATED', sourceService: 'auth-service' })
    ).status,
    201
  );
  assert.equal(
    (await request(app).get('/?eventType=USER_CREATED').set('Authorization', admin)).body.data
      .auditLogs.length,
    1
  );
  assert.equal((await request(app).delete('/1').set('Authorization', admin)).status, 404);
  assert.deepEqual(
    await service.handleDomainEvent(
      { eventId: 'e', eventType: 'USER_CREATED' },
      { topic: 'user-events' }
    ),
    { duplicate: true }
  );
  assert.deepEqual(await service.handleDomainEvent({ eventType: 'bad' }), { skipped: true });
});
