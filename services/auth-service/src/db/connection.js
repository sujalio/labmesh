/**
 * MongoDB Connection and Health Check Manager
 *
 * Provides connection management with bounded timeouts, initial connection retry with
 * backoff, readiness health check probes, and clean teardown during graceful shutdown.
 *
 * Architecture & Recovery Model:
 * 1. Initial Connection Recovery:
 *    If MongoDB is unavailable at startup, the service remains alive (serving /health/live)
 *    and readiness (/health/ready) returns HTTP 503. A bounded, non-overlapping retry loop
 *    continues attempting connection at a documented interval (MONGODB_RETRY_INTERVAL_MS).
 *    Once MongoDB becomes available, the connection is established and readiness returns 200
 *    without requiring a service restart.
 *
 * 2. Post-Establishment Disconnection:
 *    Once a connection is established, Mongoose's internal driver maintains connection pooling,
 *    heartbeat monitoring, and automatic socket reconnection. Connection loss fires 'disconnected'
 *    (readiness probe returns 503), and recovery fires 'reconnected' (readiness returns 200).
 *
 * 3. Graceful Teardown:
 *    During shutdown, stopDbConnectionRetries() cancels any pending retry timers and sets
 *    an isShutdown flag. Any in-flight connection attempt is immediately aborted/closed upon
 *    completion to prevent establishing a connection after shutdown has begun.
 */

import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';
import { sanitizeMongoUri } from '../config/env.js';

let isConnecting = false;
let isShutdown = false;
let retryTimer = null;
let currentAttempt = 0;
let listenersRegistered = false;

/**
 * Sanitizes error messages to prevent credential leakage in logs.
 *
 * @param {string | undefined} msg
 * @returns {string}
 */
function sanitizeErrorMessage(msg) {
  if (!msg || typeof msg !== 'string') return '';
  return sanitizeMongoUri(msg);
}

/**
 * Initializes database event listeners for structured logging.
 * Registered once per process lifetime.
 */
function setupConnectionListeners() {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    logger.info({ event: 'db_connected' }, 'MongoDB connection established');
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn({ event: 'db_disconnected' }, 'MongoDB connection lost');
  });

  mongoose.connection.on('reconnected', () => {
    logger.info({ event: 'db_reconnected' }, 'MongoDB reconnected');
  });

  mongoose.connection.on('error', (err) => {
    logger.error(
      {
        event: 'db_error',
        errName: err.name,
        errMsg: sanitizeErrorMessage(err.message),
      },
      'MongoDB connection error occurred'
    );
  });
}

setupConnectionListeners();

/**
 * Executes a single bounded connection attempt to MongoDB.
 *
 * @param {string} uri - Target MongoDB URI
 * @param {number} connectTimeoutMs - Per-attempt timeout
 * @param {number} attemptNumber - Attempt sequence counter
 * @returns {Promise<boolean>}
 */
async function executeSingleConnect(uri, connectTimeoutMs, attemptNumber) {
  if (isShutdown) {
    return false;
  }

  if (mongoose.connection.readyState === 1) {
    return true;
  }

  if (isConnecting) {
    return false;
  }

  isConnecting = true;
  const maskedUri = sanitizeMongoUri(uri);

  try {
    logger.info(
      {
        event: 'db_connecting',
        attempt: attemptNumber,
        targetUri: maskedUri,
        timeoutMs: connectTimeoutMs,
      },
      `Initiating MongoDB connection (attempt ${attemptNumber})`
    );

    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: connectTimeoutMs,
      connectTimeoutMS: connectTimeoutMs,
      heartbeatFrequencyMS: 5000,
    });

    isConnecting = false;

    // Guard: if shutdown was signaled while connect was in flight, disconnect immediately
    if (isShutdown) {
      logger.info(
        { event: 'db_connect_aborted_shutdown' },
        'Connection established during shutdown; disconnecting immediately.'
      );
      await mongoose.disconnect();
      return false;
    }

    return true;
  } catch (err) {
    isConnecting = false;

    if (isShutdown) {
      return false;
    }

    logger.warn(
      {
        event: 'db_connection_attempt_failed',
        attempt: attemptNumber,
        errName: err.name,
        errMsg: sanitizeErrorMessage(err.message),
        targetUri: maskedUri,
      },
      `MongoDB connection attempt ${attemptNumber} failed`
    );

    return false;
  }
}

/**
 * Schedules the next connection retry with bounded timers.
 * Guarantees attempts do not overlap and stop immediately during shutdown.
 *
 * @param {string} uri - MongoDB URI
 * @param {number} connectTimeoutMs - Per-attempt connection timeout
 * @param {number} retryIntervalMs - Interval between retry attempts
 */
function scheduleRetry(uri, connectTimeoutMs, retryIntervalMs) {
  if (isShutdown || mongoose.connection.readyState === 1) {
    return;
  }

  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  logger.info(
    {
      event: 'db_retry_scheduled',
      nextAttempt: currentAttempt + 1,
      retryIntervalMs,
    },
    `Scheduling next MongoDB connection attempt in ${retryIntervalMs}ms`
  );

  retryTimer = setTimeout(async () => {
    retryTimer = null;
    if (isShutdown || mongoose.connection.readyState === 1) {
      return;
    }

    currentAttempt += 1;
    const connected = await executeSingleConnect(uri, connectTimeoutMs, currentAttempt);

    if (!connected && !isShutdown && mongoose.connection.readyState !== 1) {
      scheduleRetry(uri, connectTimeoutMs, retryIntervalMs);
    }
  }, retryIntervalMs);

  // Prevent retry timer from blocking process exit if unref is supported
  if (typeof retryTimer.unref === 'function') {
    retryTimer.unref();
  }
}

/**
 * Initiates connection to MongoDB with bounded timeouts and optional background retry.
 *
 * @param {string} uri - MongoDB connection URI
 * @param {number} [connectTimeoutMs=5000] - Server selection & connection timeout
 * @param {object} [options={}] - Retry options
 * @param {boolean} [options.enableRetry=true] - Whether to retry if initial connection fails
 * @param {number} [options.retryIntervalMs=5000] - Milliseconds between retry attempts
 * @returns {Promise<boolean>} - Resolves true if connected immediately, false if deferred to retry
 */
export async function connectDb(uri, connectTimeoutMs = 5000, options = {}) {
  const enableRetry = options.enableRetry !== false;
  const retryIntervalMs = options.retryIntervalMs || 5000;

  currentAttempt = 1;
  const connected = await executeSingleConnect(uri, connectTimeoutMs, currentAttempt);

  if (!connected && enableRetry && !isShutdown) {
    scheduleRetry(uri, connectTimeoutMs, retryIntervalMs);
  }

  return connected;
}

/**
 * Stops any active connection retry loop and cancels pending timers.
 * Marks connection manager as shutting down to prevent subsequent connections.
 */
export function stopDbConnectionRetries() {
  isShutdown = true;
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

/**
 * Checks whether connection retry activity is currently active.
 *
 * @returns {boolean}
 */
export function isRetryActive() {
  return retryTimer !== null || isConnecting;
}

/**
 * Performs a bounded readiness healthcheck on MongoDB.
 *
 * @param {number} [timeoutMs=2000] - Maximum milliseconds to wait for ping
 * @returns {Promise<{ ready: boolean; reason?: string }>}
 */
export async function checkDbReadiness(timeoutMs = 2000) {
  if (mongoose.connection.readyState !== 1) {
    return {
      ready: false,
      reason: 'Database is not connected',
    };
  }

  try {
    const pingPromise = mongoose.connection.db.admin().ping();
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Readiness ping timed out')), timeoutMs).unref();
    });

    await Promise.race([pingPromise, timeoutPromise]);
    return { ready: true };
  } catch (err) {
    logger.warn(
      {
        event: 'db_readiness_check_failed',
        errName: err.name,
        errMsg: sanitizeErrorMessage(err.message),
      },
      'Database readiness ping check failed'
    );
    return {
      ready: false,
      reason: 'Database ping check failed or timed out',
    };
  }
}

/**
 * Gracefully closes the MongoDB connection and stops all retry activity.
 *
 * @returns {Promise<void>}
 */
export async function disconnectDb() {
  stopDbConnectionRetries();

  if (mongoose.connection.readyState !== 0) {
    logger.info({ event: 'db_disconnecting' }, 'Closing MongoDB connection');
    await mongoose.disconnect();
    logger.info({ event: 'db_disconnected' }, 'MongoDB connection closed gracefully');
  }
}

/**
 * Returns the current MongoDB connection readyState.
 * 0: disconnected, 1: connected, 2: connecting, 3: disconnecting
 *
 * @returns {number}
 */
export function getDbReadyState() {
  return mongoose.connection.readyState;
}

/**
 * Resets internal module state for isolated unit testing.
 *
 * @returns {Promise<void>}
 */
export async function resetConnectionState() {
  stopDbConnectionRetries();
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect().catch(() => {});
  }
  isConnecting = false;
  isShutdown = false;
  retryTimer = null;
  currentAttempt = 0;
}
