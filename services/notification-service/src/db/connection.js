import mongoose from 'mongoose';
import { sanitizeMongoUri } from '../config/env.js';

const SERVICE_NAME = 'notification-service';

let isConnecting = false;
let isShutdown = false;
let retryTimer = null;
let currentAttempt = 0;
let listenersRegistered = false;

function sanitizeErrorMessage(msg) {
  if (!msg || typeof msg !== 'string') return '';
  return sanitizeMongoUri(msg);
}

function setupConnectionListeners() {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    console.log(`[${SERVICE_NAME}] MongoDB connection established`);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn(`[${SERVICE_NAME}] MongoDB connection lost`);
  });

  mongoose.connection.on('reconnected', () => {
    console.log(`[${SERVICE_NAME}] MongoDB reconnected`);
  });

  mongoose.connection.on('error', (err) => {
    console.error(
      `[${SERVICE_NAME}] MongoDB error (${err.name}):`,
      sanitizeErrorMessage(err.message)
    );
  });
}

setupConnectionListeners();

async function executeSingleConnect(uri, connectTimeoutMs, attemptNumber) {
  if (isShutdown) return false;
  if (mongoose.connection.readyState === 1) return true;
  if (isConnecting) return false;

  isConnecting = true;
  const maskedUri = sanitizeMongoUri(uri);

  try {
    console.log(
      `[${SERVICE_NAME}] Connecting to MongoDB (attempt ${attemptNumber}, target=${maskedUri})`
    );
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: connectTimeoutMs,
      connectTimeoutMS: connectTimeoutMs,
      heartbeatFrequencyMS: 5000,
    });
    isConnecting = false;

    if (isShutdown) {
      await mongoose.disconnect();
      return false;
    }

    return true;
  } catch (err) {
    isConnecting = false;
    if (!isShutdown) {
      console.warn(
        `[${SERVICE_NAME}] MongoDB connection attempt ${attemptNumber} failed (${err.name}):`,
        sanitizeErrorMessage(err.message)
      );
    }
    return false;
  }
}

function scheduleRetry(uri, connectTimeoutMs, retryIntervalMs) {
  if (isShutdown || mongoose.connection.readyState === 1) return;

  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  retryTimer = setTimeout(async () => {
    retryTimer = null;
    if (isShutdown || mongoose.connection.readyState === 1) return;

    currentAttempt += 1;
    const connected = await executeSingleConnect(uri, connectTimeoutMs, currentAttempt);
    if (!connected && !isShutdown && mongoose.connection.readyState !== 1) {
      scheduleRetry(uri, connectTimeoutMs, retryIntervalMs);
    }
  }, retryIntervalMs);

  if (typeof retryTimer.unref === 'function') {
    retryTimer.unref();
  }
}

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

export function stopDbConnectionRetries() {
  isShutdown = true;
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

export async function checkDbReadiness(timeoutMs = 2000) {
  if (mongoose.connection.readyState !== 1) {
    return { ready: false, reason: 'Database is not connected' };
  }

  try {
    const pingPromise = mongoose.connection.db.admin().ping();
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Readiness ping timed out')), timeoutMs).unref();
    });
    await Promise.race([pingPromise, timeoutPromise]);
    return { ready: true };
  } catch {
    return { ready: false, reason: 'Database ping check failed or timed out' };
  }
}

export async function disconnectDb() {
  stopDbConnectionRetries();
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
