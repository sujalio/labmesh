import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createNotificationHub } from '../src/infra/ws.hub.js';
import { createNotificationService } from '../src/services/notification.service.js';

const secret = 'notification-websocket-test-secret-32chars';
const userId = 'ws-user-1';
const token = (jti = 'ws-jti') =>
  jwt.sign({ email: 'ws@example.test', role: 'user' }, secret, {
    algorithm: 'HS256',
    issuer: 'labmesh-auth',
    subject: userId,
    jwtid: jti,
    expiresIn: '5m',
  });

async function receiveText(socket) {
  let buffered = Buffer.alloc(0);
  while (true) {
    const [chunk] = await once(socket, 'data');
    buffered = Buffer.concat([buffered, chunk]);
    if (buffered.length < 2) continue;
    let length = buffered[1] & 0x7f;
    let offset = 2;
    if (length === 126) {
      if (buffered.length < 4) continue;
      length = buffered.readUInt16BE(2);
      offset = 4;
    }
    if (buffered.length < offset + length) continue;
    const text = buffered.subarray(offset, offset + length).toString();
    socket.unshift(buffered.subarray(offset + length));
    return JSON.parse(text);
  }
}

async function setup() {
  const rows = [];
  let serial = 0;
  const repository = {
    async create(data) {
      const record = { id: String(++serial), ...data };
      rows.push(record);
      return record;
    },
    async updateById(id, patch) {
      const record = rows.find((row) => row.id === id);
      Object.assign(record, patch);
      return record;
    },
  };
  const hub = createNotificationHub();
  const service = createNotificationService({
    notificationRepository: repository,
    realtimeHub: hub,
  });
  const app = createApp({
    jwtSecret: secret,
    notificationService: service,
    notificationRepository: repository,
  });
  const server = createServer(app);
  hub.attach(server, {
    jwtSecret: secret,
    tokenRevocationStore: { isAccessTokenRevoked: async (jti) => jti === 'revoked' },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, hub, service, rows, port: server.address().port };
}

function openSocket(port, authorization, path = '/ws') {
  const socket = connect(port, '127.0.0.1');
  const key = randomBytes(16).toString('base64');
  const auth = authorization ? `Authorization: ${authorization}\r\n` : '';
  socket.write(
    `GET ${path} HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n${auth}\r\n`
  );
  return socket;
}

async function handshake(socket) {
  const [chunk] = await once(socket, 'data');
  const raw = chunk.toString('latin1');
  const end = raw.indexOf('\r\n\r\n') + 4;
  if (end >= 4 && end < chunk.length) socket.unshift(chunk.subarray(end));
  return raw.slice(0, end);
}

describe('Notification WebSocket push', () => {
  it('rejects missing, revoked, and non-WebSocket paths before upgrade', async () => {
    const ctx = await setup();
    try {
      const missing = openSocket(ctx.port, null);
      assert.match(await handshake(missing), /^HTTP\/1\.1 401 Unauthorized/);
      const revoked = openSocket(ctx.port, `Bearer ${token('revoked')}`);
      assert.match(await handshake(revoked), /^HTTP\/1\.1 401 Unauthorized/);
      const wrongPath = openSocket(ctx.port, `Bearer ${token()}`, '/elsewhere');
      assert.match(await handshake(wrongPath), /^HTTP\/1\.1 404 Not Found/);
    } finally {
      ctx.hub.close();
      await new Promise((resolve) => ctx.server.close(resolve));
    }
  });

  it('authenticates header/query tokens, pushes persisted events, and leaves offline events pending', async () => {
    const ctx = await setup();
    let headerSocket;
    let querySocket;
    try {
      headerSocket = openSocket(ctx.port, `Bearer ${token()}`);
      assert.match(await handshake(headerSocket), /^HTTP\/1\.1 101 Switching Protocols/);
      assert.deepEqual(await receiveText(headerSocket), {
        type: 'connected',
        data: { userId },
      });
      querySocket = openSocket(
        ctx.port,
        null,
        `/ws?token=${encodeURIComponent(token('query-jti'))}`
      );
      assert.match(await handshake(querySocket), /^HTTP\/1\.1 101 Switching Protocols/);
      assert.deepEqual(await receiveText(querySocket), {
        type: 'connected',
        data: { userId },
      });

      const result = await ctx.service.handleDomainEvent({
        eventId: 'event-live',
        eventType: 'JOB_COMPLETED',
        data: { userId, jobId: 'job-1' },
      });
      const pushed = await receiveText(headerSocket);
      assert.equal(pushed.type, 'notification');
      assert.equal(pushed.data.eventId, 'event-live');
      assert.equal(result.notification.deliveryStatus, 'DELIVERED');
      assert.ok(result.notification.deliveredAt);
      assert.equal(ctx.rows[0].deliveryStatus, 'DELIVERED');

      const offline = await ctx.service.handleDomainEvent({
        eventId: 'event-offline',
        eventType: 'JOB_QUEUED',
        data: { userId: 'offline-user', jobId: 'job-2' },
      });
      assert.equal(offline.notification.deliveryStatus, 'PENDING');
      assert.equal(offline.notification.deliveredAt, null);
    } finally {
      headerSocket?.destroy();
      querySocket?.destroy();
      ctx.hub.close();
      await new Promise((resolve) => ctx.server.close(resolve));
    }
  });

  it('echoes a supplied request ID and generates one when absent', async () => {
    const ctx = await setup();
    try {
      const supplied = await globalThis.fetch(`http://127.0.0.1:${ctx.port}/health/live`, {
        headers: { 'X-Request-ID': 'correlation-test-42' },
      });
      assert.equal(supplied.headers.get('x-request-id'), 'correlation-test-42');
      const generated = await globalThis.fetch(`http://127.0.0.1:${ctx.port}/health/live`);
      assert.match(generated.headers.get('x-request-id'), /^[0-9a-f-]{36}$/i);

      const proxied = await globalThis.fetch(`http://127.0.0.1:${ctx.port}/health/live`, {
        headers: { 'X-Forwarded-Prefix': '/api/v1/notifications' },
      });
      assert.equal(proxied.headers.get('x-request-id'), null);
    } finally {
      ctx.hub.close();
      await new Promise((resolve) => ctx.server.close(resolve));
    }
  });
});
