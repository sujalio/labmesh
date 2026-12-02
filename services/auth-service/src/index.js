import fs from 'node:fs';
import { loadEnv, sanitizeMongoUri } from './config/env.js';
import { logger } from './utils/logger.js';
import {
  connectDb,
  disconnectDb,
  checkDbReadiness,
  stopDbConnectionRetries,
} from './db/connection.js';
import { createApp } from './app.js';
import './models/user.model.js';
import { createRedisClient } from './infra/redis.client.js';
import { createTokenRepository } from './repositories/token.repository.js';
import { createKafkaProducer } from './infra/kafka.producer.js';
import { createUserEventsPublisher } from './events/user-events.publisher.js';

// Automatically load local .env file if running on host development machine
if (fs.existsSync('.env')) {
  try {
    process.loadEnvFile('.env');
  } catch {
    // Fallback to existing process environment
  }
}

let env;
try {
  env = loadEnv();
} catch (err) {
  logger.fatal(
    { event: 'startup_config_error', error: err.message },
    'Failed to load configuration'
  );
  process.exit(1);
}

const redisClient = createRedisClient(env.redisUrl);
const tokenRepository = createTokenRepository(redisClient);
const kafkaClient = createKafkaProducer({ brokers: env.kafkaBrokers, clientId: env.kafkaClientId });
const eventPublisher = createUserEventsPublisher({
  producer: kafkaClient.producer,
  topic: env.kafkaUserEventsTopic,
  logger,
});
const app = createApp({
  dbChecker: checkDbReadiness,
  readinessTimeoutMs: env.mongodbReadinessTimeoutMs,
  jwtSecret: env.jwtSecret,
  jwtExpiresIn: env.jwtExpiresIn,
  jwtRefreshSecret: env.jwtRefreshSecret,
  jwtRefreshExpiresIn: env.jwtRefreshExpiresIn,
  tokenRepository,
  eventPublisher,
  redisChecker: redisClient.checkRedisReadiness,
});

redisClient
  .connectRedis()
  .catch((error) =>
    logger.warn({ event: 'redis_connect_failed', errName: error.name }, 'Redis connection deferred')
  );
kafkaClient
  .connect()
  .catch((error) =>
    logger.warn({ event: 'kafka_connect_failed', errName: error.name }, 'Kafka connection deferred')
  );

const server = app.listen(env.port, () => {
  logger.info(
    {
      event: 'server_started',
      port: env.port,
      nodeEnv: env.nodeEnv,
      mongoTarget: sanitizeMongoUri(env.mongodbUri),
      connectTimeoutMs: env.mongodbConnectTimeoutMs,
      readinessTimeoutMs: env.mongodbReadinessTimeoutMs,
    },
    `Auth Service shell listening on port ${env.port}`
  );

  // Initiate database connection asynchronously with bounded retry.
  // The service continues running and serves /health/live immediately,
  // while /health/ready returns 503 until MongoDB is available.
  connectDb(env.mongodbUri, env.mongodbConnectTimeoutMs, {
    retryIntervalMs: env.mongodbRetryIntervalMs,
    enableRetry: true,
  }).catch((err) => {
    logger.warn(
      { event: 'background_db_connect_error', errName: err.name, errMsg: err.message },
      'Background MongoDB connection attempt returned an error'
    );
  });
});

let isShuttingDown = false;

/**
 * Handles graceful process shutdown.
 *
 * @param {string} signal - Triggering signal (e.g., SIGTERM, SIGINT)
 */
async function handleShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  // Immediately cancel any pending connection retry timers and prevent new connections
  stopDbConnectionRetries();

  logger.info(
    { event: 'shutdown_initiated', signal },
    `Received ${signal}. Starting graceful shutdown.`
  );

  // Stop accepting incoming HTTP connections
  server.close(async () => {
    logger.info(
      { event: 'http_server_closed' },
      'HTTP server closed. No longer accepting requests.'
    );

    try {
      await disconnectDb();
      await kafkaClient.disconnect().catch(() => {});
      await redisClient.disconnectRedis().catch(() => {});
      logger.info({ event: 'shutdown_complete' }, 'Graceful shutdown completed successfully.');
      process.exit(0);
    } catch (err) {
      logger.error(
        { event: 'shutdown_error', errName: err.name, errMsg: err.message },
        'Error encountered during database disconnection'
      );
      process.exit(1);
    }
  });

  // Force exit if shutdown exceeds 10 seconds
  setTimeout(() => {
    logger.error(
      { event: 'shutdown_forced_timeout' },
      'Graceful shutdown timed out. Forcing process exit.'
    );
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error(
    {
      event: 'unhandled_rejection',
      reason:
        reason instanceof Error
          ? { name: reason.name, message: reason.message, stack: reason.stack }
          : reason,
    },
    'Unhandled promise rejection detected'
  );
});

process.on('uncaughtException', (err) => {
  logger.fatal(
    {
      event: 'uncaught_exception',
      errName: err.name,
      errMsg: err.message,
      stack: err.stack,
    },
    'Uncaught exception detected. Process terminating.'
  );
  process.exit(1);
});
