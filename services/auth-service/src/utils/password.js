import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Buffer } from 'node:buffer';

const scrypt = promisify(scryptCallback);
const PARAMS = Object.freeze({ N: 16384, r: 8, p: 1 });
const KEY_LENGTH = 64;

// Valid hash of a fixed, unused value; unknown accounts take the same scrypt path.
export const DUMMY_PASSWORD_HASH =
  'scrypt$16384$8$1$00000000000000000000000000000000$940d2679604e35e38e141a80f7706ba8d142b1ebfb0d77685ffea946d4c8307ec4a261ae931e965bb112bd2316df14ac9fb474e4ab878e33f469c090413f134f';

export async function hashPassword(plainPassword) {
  const salt = randomBytes(16);
  const derived = await scrypt(plainPassword, salt, KEY_LENGTH, PARAMS);
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(plainPassword, storedHash) {
  if (typeof plainPassword !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (
    parts.length !== 6 ||
    parts[0] !== 'scrypt' ||
    parts[1] !== String(PARAMS.N) ||
    parts[2] !== String(PARAMS.r) ||
    parts[3] !== String(PARAMS.p) ||
    !/^[a-f0-9]{32}$/i.test(parts[4]) ||
    !/^[a-f0-9]{128}$/i.test(parts[5])
  )
    return false;
  const expected = Buffer.from(parts[5], 'hex');
  const actual = await scrypt(plainPassword, Buffer.from(parts[4], 'hex'), KEY_LENGTH, PARAMS);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
