import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';
import { verifyAccessToken } from '../utils/jwt.js';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const frame = (opcode, payload = Buffer.alloc(0)) => {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  let header;
  if (body.length < 126) {
    header = Buffer.from([0x80 | opcode, body.length]);
  } else if (body.length <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(body.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(body.length), 2);
  }
  return Buffer.concat([header, body]);
};

function parseFrames(socket, state, chunk) {
  state.buffer = Buffer.concat([state.buffer, chunk]);
  while (state.buffer.length >= 2) {
    const first = state.buffer[0];
    const second = state.buffer[1];
    const opcode = first & 0x0f;
    const masked = Boolean(second & 0x80);
    let length = second & 0x7f;
    let offset = 2;
    if (length === 126) {
      if (state.buffer.length < 4) return;
      length = state.buffer.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (state.buffer.length < 10) return;
      const large = state.buffer.readBigUInt64BE(2);
      if (large > 1024n * 1024n) return socket.destroy();
      length = Number(large);
      offset = 10;
    }
    if (!masked || state.buffer.length < offset + 4 + length) return;
    const mask = state.buffer.subarray(offset, offset + 4);
    offset += 4;
    const payload = Buffer.from(state.buffer.subarray(offset, offset + length));
    for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
    state.buffer = state.buffer.subarray(offset + length);
    if (opcode === 0x8) {
      socket.end(frame(0x8, payload));
      return;
    }
    if (opcode === 0x9) socket.write(frame(0x0a, payload));
  }
}

export function createNotificationHub({ logger = console } = {}) {
  const users = new Map();
  const sockets = new Set();
  const timers = new Set();
  let server;

  function reject(socket, status, reason) {
    socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
  }

  function detach(socket, userId) {
    sockets.delete(socket);
    const set = users.get(userId);
    set?.delete(socket);
    if (set?.size === 0) users.delete(userId);
  }

  async function upgrade(req, socket) {
    let pathname;
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
      return reject(socket, 404, 'Not Found');
    }
    if (pathname !== '/ws') return reject(socket, 404, 'Not Found');
    let token = /^Bearer\s+([^\s]+)$/i.exec(req.headers.authorization || '')?.[1];
    if (!token) {
      try {
        token = new URL(req.url, 'http://localhost').searchParams.get('token');
      } catch {}
    }
    let verified;
    try {
      if (!token) throw new Error('missing token');
      verified = verifyAccessToken(token, { secret: req.jwtSecret });
      if (
        req.tokenRevocationStore &&
        verified.jti &&
        (await req.tokenRevocationStore.isAccessTokenRevoked(verified.jti))
      )
        throw new Error('revoked token');
    } catch (error) {
      return reject(
        socket,
        error.statusCode === 503 ? 503 : 401,
        error.statusCode === 503 ? 'Service Unavailable' : 'Unauthorized'
      );
    }
    const key = req.headers['sec-websocket-key'];
    if (!key || req.headers.upgrade?.toLowerCase() !== 'websocket')
      return reject(socket, 400, 'Bad Request');
    const accept = createHash('sha1')
      .update(key + GUID)
      .digest('base64');
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    const userId = String(verified.userId);
    if (!users.has(userId)) users.set(userId, new Set());
    users.get(userId).add(socket);
    sockets.add(socket);
    const state = { buffer: Buffer.alloc(0) };
    socket.on('data', (data) => parseFrames(socket, state, data));
    socket.on('close', () => detach(socket, userId));
    socket.on('error', (error) => {
      logger.warn?.('[notification-service] WebSocket error:', error.name);
      detach(socket, userId);
    });
    socket.write(frame(0x1, JSON.stringify({ type: 'connected', data: { userId } })));
  }

  return {
    attach(httpServer, options) {
      if (server) throw new Error('Notification hub is already attached');
      server = httpServer;
      server.on('upgrade', (req, socket) => {
        req.jwtSecret = options.jwtSecret;
        req.tokenRevocationStore = options.tokenRevocationStore;
        upgrade(req, socket).catch((error) => {
          logger.warn?.('[notification-service] WebSocket upgrade failed:', error.name);
          if (!socket.destroyed) reject(socket, 401, 'Unauthorized');
        });
      });
    },
    pushToUser(userId, message) {
      const connections = users.get(String(userId));
      if (!connections?.size) return false;
      const payload = frame(0x1, JSON.stringify(message));
      let delivered = false;
      for (const socket of connections) {
        if (socket.destroyed || !socket.writable) continue;
        try {
          socket.write(payload);
          delivered = true;
        } catch (error) {
          logger.warn?.('[notification-service] WebSocket push failed:', error.name);
        }
      }
      return delivered;
    },
    getConnectionCount(userId) {
      return userId === undefined ? sockets.size : users.get(String(userId))?.size || 0;
    },
    close() {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      for (const socket of sockets) {
        if (!socket.destroyed) socket.end(frame(0x8));
      }
      sockets.clear();
      users.clear();
    },
  };
}
