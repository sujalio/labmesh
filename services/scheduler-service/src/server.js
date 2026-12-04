import { loadEnv, sanitizeMongoUri } from './config/env.js';
import {
  connectDb,
  disconnectDb,
  checkDbReadiness,
  stopDbConnectionRetries,
} from './db/connection.js';
import { createApp } from './app.js';
import { createRedisClient } from './infra/redis.client.js';
import { createTokenRevocationStore } from './infra/token-revocation.store.js';
import { createResourceLock } from './infra/resource-lock.js';
import { createKafkaProducer } from './infra/kafka.producer.js';
import { createDomainEventsPublisher } from './events/domain-events.publisher.js';
import './models/reservation.model.js';

const env = loadEnv();
const redis = env.redisUrl ? createRedisClient(env.redisUrl) : null;
const tokenRevocationStore = redis ? createTokenRevocationStore(redis) : undefined;
const resourceLock = redis ? createResourceLock(redis) : undefined;
if (redis)
  redis
    .connectRedis()
    .catch((err) => console.warn('[scheduler-service] Redis connect failed:', err.name));
const kafka = createKafkaProducer({ brokers: env.kafkaBrokers, clientId: env.kafkaClientId });
const eventPublisher = createDomainEventsPublisher({
  producer: kafka.producer,
  topic: env.kafkaTopic,
  logger: console,
});
kafka
  .connect()
  .catch((err) => console.warn('[scheduler-service] Kafka producer connect failed:', err.name));

const app = createApp({
  dbChecker: checkDbReadiness,
  readinessTimeoutMs: env.mongodbReadinessTimeoutMs,
  jwtSecret: env.jwtSecret,
  tokenRevocationStore,
  eventPublisher,
  resourceLock,
});

const server = app.listen(env.port, '0.0.0.0', () => {
  console.log(
    `[scheduler-service] listening on port ${env.port} (mongoTarget=${sanitizeMongoUri(env.mongodbUri)})`
  );

  connectDb(env.mongodbUri, env.mongodbConnectTimeoutMs, {
    retryIntervalMs: env.mongodbRetryIntervalMs,
    enableRetry: true,
  }).catch((err) => {
    console.warn('[scheduler-service] Background MongoDB connect error:', err.name);
  });
});

let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`[scheduler-service] Received ${signal}. Shutting down.`);
  stopDbConnectionRetries();

  server.close(async (error) => {
    if (error) {
      console.error('[scheduler-service] HTTP server shutdown failed:', error.message);
      process.exitCode = 1;
    }
    try {
      await kafka
        .disconnect()
        .catch((err) => console.warn('[scheduler-service] Kafka disconnect failed:', err.name));
      await redis
        ?.disconnectRedis()
        .catch((err) => console.warn('[scheduler-service] Redis disconnect failed:', err.name));
      await disconnectDb();
      process.exit(process.exitCode || 0);
    } catch (dbErr) {
      console.error('[scheduler-service] Database disconnect failed:', dbErr.name);
      process.exit(1);
    }
  });

  setTimeout(() => {
    process.exit(1);
  }, 10000).unref();
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
