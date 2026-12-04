const VALID_ENVIRONMENTS = ['development', 'test', 'production'];

export function sanitizeMongoUri(uri) {
  if (!uri || typeof uri !== 'string') return '';
  return uri.replace(/\/\/(.*?)@/, '//***:***@');
}

function parseStrictPositiveInt(rawValue, varName, errors, max = Number.MAX_SAFE_INTEGER) {
  const trimmed = typeof rawValue === 'string' ? rawValue.trim() : '';
  if (!/^\d+$/.test(trimmed)) {
    errors.push(`Invalid ${varName} "${rawValue}". Must be a positive integer.`);
    return NaN;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    errors.push(`Invalid ${varName} "${rawValue}". Must be an integer between 1 and ${max}.`);
    return NaN;
  }
  return parsed;
}

export function loadEnv(envSource = process.env) {
  const errors = [];

  const nodeEnv = envSource.NODE_ENV || 'development';
  if (!VALID_ENVIRONMENTS.includes(nodeEnv)) {
    errors.push(`Invalid NODE_ENV "${nodeEnv}". Must be one of: ${VALID_ENVIRONMENTS.join(', ')}.`);
  }

  const port = parseStrictPositiveInt(envSource.PORT || '3001', 'PORT', errors, 65535);

  const mongodbUri = envSource.MONGODB_URI;
  if (!mongodbUri || typeof mongodbUri !== 'string' || mongodbUri.trim() === '') {
    errors.push('Missing required environment variable: MONGODB_URI.');
  }

  const jwtSecret = typeof envSource.JWT_SECRET === 'string' ? envSource.JWT_SECRET.trim() : '';
  if (jwtSecret.length < 32) {
    errors.push('Missing or invalid JWT_SECRET. Must be at least 32 characters.');
  }
  const schedulerServiceUrl = envSource.SCHEDULER_SERVICE_URL || 'http://scheduler-service:3003';
  if (!/^https?:\/\/[^\s/]+$/.test(schedulerServiceUrl))
    errors.push('Invalid SCHEDULER_SERVICE_URL.');
  const internalRequestTimeoutMs = parseStrictPositiveInt(
    envSource.INTERNAL_REQUEST_TIMEOUT_MS || '5000',
    'INTERNAL_REQUEST_TIMEOUT_MS',
    errors
  );
  const kafkaBrokers = (envSource.KAFKA_BROKERS || 'kafka:9092')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (!kafkaBrokers.length || kafkaBrokers.some((x) => !/^[^\s:,]+:\d+$/.test(x)))
    errors.push('KAFKA_BROKERS must be a comma-separated host:port list.');
  const kafkaTopic = envSource.KAFKA_TOPIC || 'request-events';
  if (kafkaTopic !== 'request-events')
    errors.push('KAFKA_TOPIC does not match this service event topic.');

  const mongodbConnectTimeoutMs = parseStrictPositiveInt(
    envSource.MONGODB_CONNECT_TIMEOUT_MS || '5000',
    'MONGODB_CONNECT_TIMEOUT_MS',
    errors
  );
  const mongodbReadinessTimeoutMs = parseStrictPositiveInt(
    envSource.MONGODB_READINESS_TIMEOUT_MS || '2000',
    'MONGODB_READINESS_TIMEOUT_MS',
    errors
  );
  const mongodbRetryIntervalMs = parseStrictPositiveInt(
    envSource.MONGODB_RETRY_INTERVAL_MS || '5000',
    'MONGODB_RETRY_INTERVAL_MS',
    errors
  );

  const redisUrl = typeof envSource.REDIS_URL === 'string' ? envSource.REDIS_URL.trim() : '';
  if (redisUrl && !/^rediss?:\/\//i.test(redisUrl))
    errors.push('REDIS_URL must start with redis:// or rediss://.');

  if (errors.length > 0) {
    throw new Error(`Configuration validation failed:\n - ${errors.join('\n - ')}`);
  }

  return Object.freeze({
    nodeEnv,
    port,
    mongodbUri: mongodbUri.trim(),
    jwtSecret,
    redisUrl,
    schedulerServiceUrl,
    internalRequestTimeoutMs,
    kafkaBrokers,
    kafkaClientId: envSource.KAFKA_CLIENT_ID || 'request-service',
    kafkaTopic,
    mongodbConnectTimeoutMs,
    mongodbReadinessTimeoutMs,
    mongodbRetryIntervalMs,
  });
}
