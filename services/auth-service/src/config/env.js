/**
 * Environment configuration and startup validation for Auth Service shell.
 */

const VALID_ENVIRONMENTS = ['development', 'test', 'production'];

/**
 * Sanitizes a MongoDB connection URI to mask credentials for safe logging.
 *
 * @param {string} uri - The raw connection URI
 * @returns {string} - Masked URI
 */
export function sanitizeMongoUri(uri) {
  if (!uri || typeof uri !== 'string') return '';
  return uri.replace(/\/\/(.*?)@/, '//***:***@');
}

/**
 * Validates and loads application configuration from environment variables.
 *
 * @param {Record<string, string | undefined>} [envSource=process.env]
 * @returns {Readonly<{
 *   nodeEnv: string;
 *   port: number;
 *   mongodbUri: string;
 *   mongodbConnectTimeoutMs: number;
 *   mongodbReadinessTimeoutMs: number;
 * }>}
 */
export function loadEnv(envSource = process.env) {
  const errors = [];

  const nodeEnv = envSource.NODE_ENV || 'development';
  if (!VALID_ENVIRONMENTS.includes(nodeEnv)) {
    errors.push(`Invalid NODE_ENV "${nodeEnv}". Must be one of: ${VALID_ENVIRONMENTS.join(', ')}.`);
  }

  const rawPort = envSource.PORT || '3000';
  const port = parseInt(rawPort, 10);
  if (isNaN(port) || port < 1 || port > 65535) {
    errors.push(`Invalid PORT "${rawPort}". Must be an integer between 1 and 65535.`);
  }

  const mongodbUri = envSource.MONGODB_URI;
  if (!mongodbUri || typeof mongodbUri !== 'string' || mongodbUri.trim() === '') {
    errors.push('Missing required environment variable: MONGODB_URI.');
  }

  const jwtSecret = envSource.JWT_SECRET?.trim();
  if (!jwtSecret || jwtSecret.length < 32)
    errors.push('JWT_SECRET must be at least 32 characters.');
  const jwtExpiresIn = envSource.JWT_EXPIRES_IN || '15m';
  if (!/^\d+[smhd]$/.test(jwtExpiresIn))
    errors.push('Invalid JWT_EXPIRES_IN. Use a duration such as 15m.');
  const jwtRefreshSecret = envSource.JWT_REFRESH_SECRET?.trim();
  if (!jwtRefreshSecret || jwtRefreshSecret.length < 32 || jwtRefreshSecret === jwtSecret)
    errors.push('JWT_REFRESH_SECRET must be at least 32 characters and differ from JWT_SECRET.');
  const jwtRefreshExpiresIn = envSource.JWT_REFRESH_EXPIRES_IN || '7d';
  if (!/^\d+[smhd]$/.test(jwtRefreshExpiresIn)) errors.push('Invalid JWT_REFRESH_EXPIRES_IN.');
  const redisUrl = envSource.REDIS_URL?.trim();
  if (!redisUrl || !/^rediss?:\/\//.test(redisUrl))
    errors.push('REDIS_URL must use redis:// or rediss://.');
  const kafkaBrokers = (envSource.KAFKA_BROKERS || '').split(',').map((x) => x.trim());
  if (
    !envSource.KAFKA_BROKERS ||
    kafkaBrokers.some((x) => !/^\[[0-9a-fA-F:]+\]:\d+$/.test(x) && !/^[^\s:,]+:\d+$/.test(x))
  )
    errors.push('KAFKA_BROKERS must be a comma-separated host:port list.');

  const rawConnectTimeout = envSource.MONGODB_CONNECT_TIMEOUT_MS || '5000';
  const mongodbConnectTimeoutMs = parseInt(rawConnectTimeout, 10);
  if (isNaN(mongodbConnectTimeoutMs) || mongodbConnectTimeoutMs <= 0) {
    errors.push(
      `Invalid MONGODB_CONNECT_TIMEOUT_MS "${rawConnectTimeout}". Must be a positive integer.`
    );
  }

  const rawReadinessTimeout = envSource.MONGODB_READINESS_TIMEOUT_MS || '2000';
  const mongodbReadinessTimeoutMs = parseInt(rawReadinessTimeout, 10);
  if (isNaN(mongodbReadinessTimeoutMs) || mongodbReadinessTimeoutMs <= 0) {
    errors.push(
      `Invalid MONGODB_READINESS_TIMEOUT_MS "${rawReadinessTimeout}". Must be a positive integer.`
    );
  }

  const rawRetryInterval = envSource.MONGODB_RETRY_INTERVAL_MS || '5000';
  const mongodbRetryIntervalMs = parseInt(rawRetryInterval, 10);
  if (isNaN(mongodbRetryIntervalMs) || mongodbRetryIntervalMs <= 0) {
    errors.push(
      `Invalid MONGODB_RETRY_INTERVAL_MS "${rawRetryInterval}". Must be a positive integer.`
    );
  }

  if (errors.length > 0) {
    throw new Error(`Configuration validation failed:\n - ${errors.join('\n - ')}`);
  }

  return Object.freeze({
    nodeEnv,
    port,
    mongodbUri: mongodbUri.trim(),
    jwtSecret,
    jwtExpiresIn,
    jwtRefreshSecret,
    jwtRefreshExpiresIn,
    redisUrl,
    kafkaBrokers,
    kafkaClientId: envSource.KAFKA_CLIENT_ID || 'auth-service',
    kafkaUserEventsTopic: envSource.KAFKA_USER_EVENTS_TOPIC || 'user-events',
    mongodbConnectTimeoutMs,
    mongodbReadinessTimeoutMs,
    mongodbRetryIntervalMs,
  });
}
