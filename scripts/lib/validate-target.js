/**
 * Target Validation Utility for Transaction Verification Check
 *
 * Enforces strict safety rules before connecting or executing database operations:
 * 1. Requires an explicit, valid MONGO_HOST_PORT (positive integer between 1 and 65535).
 *    No silent default to 27017.
 * 2. Target database must be exactly 'labmesh_tx_verify'.
 * 3. Target host must be a local loopback address (127.0.0.1, localhost, ::1, or [::1]).
 * 4. Target port must strictly match the configured MONGO_HOST_PORT.
 * 5. If TRANSACTION_VERIFY_MONGODB_URI is provided, it is validated against all restrictions above.
 * 6. Completely ignores application MONGODB_URI.
 */

import { URL } from 'node:url';

export const REQUIRED_TEST_DB = 'labmesh_tx_verify';
export const ALLOWED_LOOPBACK_HOSTS = Object.freeze(['127.0.0.1', 'localhost', '::1', '[::1]']);

const loopbackHostSet = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/**
 * Validates target configuration and resolves the target connection URI.
 *
 * @param {Record<string, string | undefined>} [env=process.env]
 * @returns {Readonly<{
 *   targetUri: string;
 *   host: string;
 *   port: number;
 *   dbName: string;
 * }>}
 */
export function resolveAndValidateTarget(env = process.env) {
  const rawPort = env.MONGO_HOST_PORT;
  if (!rawPort || typeof rawPort !== 'string' || rawPort.trim() === '') {
    throw new Error(
      'Missing required environment variable: MONGO_HOST_PORT. An explicit port must be configured (e.g. MONGO_HOST_PORT=27018); silent default fallback is prohibited.'
    );
  }

  const trimmedPort = rawPort.trim();
  const parsedPort = parseInt(trimmedPort, 10);
  if (
    isNaN(parsedPort) ||
    parsedPort < 1 ||
    parsedPort > 65535 ||
    String(parsedPort) !== trimmedPort
  ) {
    throw new Error(
      `Invalid MONGO_HOST_PORT "${rawPort}". Must be a valid integer port between 1 and 65535.`
    );
  }

  const explicitUri = env.TRANSACTION_VERIFY_MONGODB_URI;

  if (explicitUri && explicitUri.trim() !== '') {
    let parsedUrl;
    try {
      parsedUrl = new URL(explicitUri.trim());
    } catch {
      throw new Error(`Invalid TRANSACTION_VERIFY_MONGODB_URI format: "${explicitUri}".`);
    }

    if (parsedUrl.protocol !== 'mongodb:') {
      throw new Error(
        `Invalid TRANSACTION_VERIFY_MONGODB_URI protocol "${parsedUrl.protocol}". Must be "mongodb:".`
      );
    }

    const hostname = parsedUrl.hostname.toLowerCase();
    if (!loopbackHostSet.has(hostname)) {
      throw new Error(
        `Invalid TRANSACTION_VERIFY_MONGODB_URI host "${hostname}". Target must be a local loopback address (${ALLOWED_LOOPBACK_HOSTS.join(', ')}).`
      );
    }

    const uriPort = parsedUrl.port ? parseInt(parsedUrl.port, 10) : null;
    if (uriPort !== parsedPort) {
      throw new Error(
        `TRANSACTION_VERIFY_MONGODB_URI port (${uriPort ?? 'unspecified'}) conflicts with configured MONGO_HOST_PORT (${parsedPort}).`
      );
    }

    const dbName = parsedUrl.pathname.replace(/^\//, '');
    if (dbName !== REQUIRED_TEST_DB) {
      throw new Error(
        `Invalid TRANSACTION_VERIFY_MONGODB_URI database "${dbName}". Target database must be exactly "${REQUIRED_TEST_DB}".`
      );
    }

    return Object.freeze({
      targetUri: explicitUri.trim(),
      host: hostname,
      port: parsedPort,
      dbName: REQUIRED_TEST_DB,
    });
  }

  // Construct target URI directly using loopback address and explicit MONGO_HOST_PORT
  const targetUri = `mongodb://127.0.0.1:${parsedPort}/${REQUIRED_TEST_DB}?directConnection=true`;

  return Object.freeze({
    targetUri,
    host: '127.0.0.1',
    port: parsedPort,
    dbName: REQUIRED_TEST_DB,
  });
}
