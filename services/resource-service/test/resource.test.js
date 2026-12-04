import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { verifyAccessToken } from '../src/utils/jwt.js';

const secret = 'resource-http-test-secret-with-32-characters';
const idPattern = /^[a-f0-9]{24}$/;

function token(role = 'user', options = {}) {
  return jwt.sign({ email: `${role}@example.test`, role, ...options.payload }, secret, {
    algorithm: 'HS256',
    issuer: 'labmesh-auth',
    subject: '507f1f77bcf86cd799439011',
    expiresIn: options.expiresIn || '15m',
  });
}

function bearer(role) {
  return `Bearer ${token(role)}`;
}

function createStubRepository() {
  const records = new Map();
  let serial = 1;
  return {
    records,
    async create(data) {
      if ([...records.values()].some((record) => record.name === data.name))
        throw Object.assign(new Error('duplicate key'), { code: 11000 });
      const now = new Date().toISOString();
      const resource = {
        id: serial.toString(16).padStart(24, '0'),
        ...data,
        createdAt: now,
        updatedAt: now,
      };
      serial += 1;
      records.set(resource.id, resource);
      return resource;
    },
    async findAll({ adminStatus, capability, limit, offset }) {
      const filtered = [...records.values()].filter(
        (record) =>
          (adminStatus === undefined || record.adminStatus === adminStatus) &&
          (capability === undefined || record.capabilities.includes(capability))
      );
      return {
        resources: filtered.slice(offset, offset + limit),
        total: filtered.length,
        limit,
        offset,
      };
    },
    async findById(id) {
      return idPattern.test(id) ? records.get(id) || null : null;
    },
    async updateById(id, patch) {
      const current = records.get(id);
      if (!idPattern.test(id) || !current) return null;
      if ([...records.values()].some((record) => record.id !== id && record.name === patch.name))
        throw Object.assign(new Error('duplicate key'), { code: 11000 });
      const updated = { ...current, ...patch, updatedAt: new Date().toISOString() };
      records.set(id, updated);
      return updated;
    },
    async deleteById(id) {
      return idPattern.test(id) && records.delete(id);
    },
  };
}

function fixture(eventPublisher) {
  const repository = createStubRepository();
  return {
    app: createApp({ jwtSecret: secret, resourceRepository: repository, eventPublisher }),
    repository,
  };
}

const payload = {
  name: 'GPU Node 01',
  capabilities: [' cuda ', '24gb-vram', 'cuda'],
  metadata: { rack: 'lab-a' },
};

describe('Resource JWT verification', () => {
  it('accepts Auth Service access claims', () => {
    assert.deepEqual(verifyAccessToken(token('admin'), { secret }), {
      userId: '507f1f77bcf86cd799439011',
      email: 'admin@example.test',
      role: 'admin',
      jti: null,
    });
  });

  it('rejects tampered, expired, wrong-secret, and refresh tokens', () => {
    const valid = token();
    assert.throws(() => verifyAccessToken(`${valid}x`, { secret }), /Invalid token/);
    assert.throws(() => verifyAccessToken(valid, { secret: 'wrong' }), /Invalid token/);
    assert.throws(
      () => verifyAccessToken(token('user', { expiresIn: '-1s' }), { secret }),
      (error) => error.code === 'TOKEN_EXPIRED'
    );
    assert.throws(
      () => verifyAccessToken(token('user', { payload: { type: 'refresh' } }), { secret }),
      (error) => error.code === 'INVALID_TOKEN'
    );
  });
});

describe('Resource HTTP API', () => {
  it('publishes create, update, and delete events with the authenticated actor', async () => {
    const events = [];
    const { app } = fixture({ publish: async (...event) => events.push(event) });
    const created = await request(app)
      .post('/')
      .set('Authorization', bearer('admin'))
      .send(payload);
    const id = created.body.data.resource.id;
    await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer('admin'))
      .send({ adminStatus: 'disabled' });
    await request(app).delete(`/${id}`).set('Authorization', bearer('admin'));
    assert.deepEqual(
      events.map(([type]) => type),
      ['RESOURCE_CREATED', 'RESOURCE_UPDATED', 'RESOURCE_DELETED']
    );
    assert.ok(events.every(([, data]) => data.entityType === 'resource'));
    assert.ok(events.every(([, data]) => data.actorUserId === '507f1f77bcf86cd799439011'));
  });

  it('requires authentication for every CRUD endpoint', async () => {
    const { app } = fixture();
    const calls = [
      request(app).get('/'),
      request(app).get('/507f1f77bcf86cd799439011'),
      request(app).post('/').send(payload),
      request(app).patch('/507f1f77bcf86cd799439011').send({ adminStatus: 'disabled' }),
      request(app).delete('/507f1f77bcf86cd799439011'),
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
      `Bearer ${token('user', { expiresIn: '-1s' })}`,
    ]) {
      const response = await request(app).get('/').set('Authorization', header);
      assert.equal(response.status, 401);
    }
  });

  it('lets users read but denies all writes', async () => {
    const { app, repository } = fixture();
    const resource = await repository.create({
      name: 'Printer',
      capabilities: [],
      adminStatus: 'enabled',
      metadata: {},
    });
    assert.equal((await request(app).get('/').set('Authorization', bearer('user'))).status, 200);
    assert.equal(
      (await request(app).get(`/${resource.id}`).set('Authorization', bearer('user'))).status,
      200
    );
    const writes = [
      request(app).post('/').set('Authorization', bearer('user')).send(payload),
      request(app)
        .patch(`/${resource.id}`)
        .set('Authorization', bearer('user'))
        .send({ name: 'Changed' }),
      request(app).delete(`/${resource.id}`).set('Authorization', bearer('user')),
    ];
    for (const call of writes) {
      const response = await call;
      assert.equal(response.status, 403);
      assert.equal(response.body.error.code, 'FORBIDDEN');
    }
  });

  it('lets an admin create a normalized resource with defaults and timestamps', async () => {
    const { app } = fixture();
    const response = await request(app)
      .post('/')
      .set('Authorization', bearer('admin'))
      .send(payload);
    assert.equal(response.status, 201);
    assert.equal(response.body.status, 'ok');
    assert.match(response.body.data.resource.id, idPattern);
    assert.equal(response.body.data.resource.name, payload.name);
    assert.deepEqual(response.body.data.resource.capabilities, ['cuda', '24gb-vram']);
    assert.equal(response.body.data.resource.adminStatus, 'enabled');
    assert.deepEqual(response.body.data.resource.metadata, { rack: 'lab-a' });
    assert.ok(response.body.data.resource.createdAt);
    assert.ok(response.body.data.resource.updatedAt);
  });

  it('returns 409 for duplicate names on create and update', async () => {
    const { app } = fixture();
    const first = await request(app).post('/').set('Authorization', bearer('admin')).send(payload);
    const second = await request(app)
      .post('/')
      .set('Authorization', bearer('admin'))
      .send({ name: 'Another' });
    const duplicate = await request(app)
      .post('/')
      .set('Authorization', bearer('admin'))
      .send(payload);
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'RESOURCE_ALREADY_EXISTS');
    const update = await request(app)
      .patch(`/${second.body.data.resource.id}`)
      .set('Authorization', bearer('admin'))
      .send({ name: first.body.data.resource.name });
    assert.equal(update.status, 409);
    assert.equal(update.body.error.code, 'RESOURCE_ALREADY_EXISTS');
  });

  it('rejects invalid create payloads, malformed JSON, and oversized JSON', async () => {
    const { app } = fixture();
    const invalid = [
      {},
      { name: ' ' },
      { name: 'x'.repeat(121) },
      { name: 'X', capabilities: [''] },
      { name: 'X', capabilities: Array(51).fill('a') },
      { name: 'X', adminStatus: 'unknown' },
      { name: 'X', metadata: [] },
    ];
    for (const body of invalid) {
      const response = await request(app)
        .post('/')
        .set('Authorization', bearer('admin'))
        .send(body);
      assert.equal(response.status, 400);
      assert.equal(response.body.error.code, 'VALIDATION_ERROR');
    }
    const malformed = await request(app)
      .post('/')
      .set('Authorization', bearer('admin'))
      .set('Content-Type', 'application/json')
      .send('{broken');
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error.code, 'INVALID_JSON');
    const oversized = await request(app)
      .post('/')
      .set('Authorization', bearer('admin'))
      .send({ name: 'X', metadata: { data: 'x'.repeat(17000) } });
    assert.equal(oversized.status, 413);
    assert.equal(oversized.body.error.code, 'PAYLOAD_TOO_LARGE');
  });

  it('filters and paginates the list and rejects invalid query values', async () => {
    const { app, repository } = fixture();
    await repository.create({
      name: 'A',
      capabilities: ['cuda'],
      adminStatus: 'enabled',
      metadata: {},
    });
    await repository.create({
      name: 'B',
      capabilities: ['cuda'],
      adminStatus: 'disabled',
      metadata: {},
    });
    await repository.create({
      name: 'C',
      capabilities: ['cpu'],
      adminStatus: 'disabled',
      metadata: {},
    });
    const response = await request(app)
      .get('/?adminStatus=disabled&capability=cuda&limit=1&offset=0')
      .set('Authorization', bearer('user'));
    assert.equal(response.status, 200);
    assert.equal(response.body.data.total, 1);
    assert.equal(response.body.data.limit, 1);
    assert.equal(response.body.data.offset, 0);
    assert.equal(response.body.data.resources[0].name, 'B');
    for (const query of [
      'adminStatus=bad',
      'capability=%20',
      'limit=0',
      'limit=101',
      'offset=-1',
    ]) {
      const invalid = await request(app).get(`/?${query}`).set('Authorization', bearer('user'));
      assert.equal(invalid.status, 400);
      assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
    }
  });

  it('returns 404 for missing or invalid resource IDs', async () => {
    const { app } = fixture();
    for (const id of ['invalid', '507f1f77bcf86cd799439011']) {
      const response = await request(app).get(`/${id}`).set('Authorization', bearer('user'));
      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, 'RESOURCE_NOT_FOUND');
    }
  });

  it('updates status, capabilities and metadata, and rejects empty or missing updates', async () => {
    const { app } = fixture();
    const created = await request(app)
      .post('/')
      .set('Authorization', bearer('admin'))
      .send(payload);
    const id = created.body.data.resource.id;
    const updated = await request(app)
      .patch(`/${id}`)
      .set('Authorization', bearer('admin'))
      .send({
        adminStatus: 'disabled',
        capabilities: [' cpu ', 'cpu'],
        metadata: { rack: 'lab-b' },
      });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.resource.adminStatus, 'disabled');
    assert.deepEqual(updated.body.data.resource.capabilities, ['cpu']);
    assert.deepEqual(updated.body.data.resource.metadata, { rack: 'lab-b' });
    const empty = await request(app).patch(`/${id}`).set('Authorization', bearer('admin')).send({});
    assert.equal(empty.status, 400);
    const missing = await request(app)
      .patch('/507f1f77bcf86cd799439011')
      .set('Authorization', bearer('admin'))
      .send({ name: 'Changed' });
    assert.equal(missing.status, 404);
  });

  it('deletes once and returns 404 on a second delete', async () => {
    const { app } = fixture();
    const created = await request(app)
      .post('/')
      .set('Authorization', bearer('admin'))
      .send(payload);
    const id = created.body.data.resource.id;
    const deleted = await request(app).delete(`/${id}`).set('Authorization', bearer('admin'));
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body.data, { deleted: true, id });
    const again = await request(app).delete(`/${id}`).set('Authorization', bearer('admin'));
    assert.equal(again.status, 404);
    assert.equal(again.body.error.code, 'RESOURCE_NOT_FOUND');
  });
});
