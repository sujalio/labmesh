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
import './models/notification-log.model.js';
import { createKafkaEventConsumer } from './infra/kafka.consumer.js';
import { createNotificationRepository } from './repositories/notification.repository.js';
import { createNotificationService } from './services/notification.service.js';
import { createNotificationHub } from './infra/ws.hub.js';

const env = loadEnv();
const redis = env.redisUrl ? createRedisClient(env.redisUrl) : null;
const tokenRevocationStore = redis ? createTokenRevocationStore(redis) : undefined;
if (redis)
  redis
    .connectRedis()
    .catch((err) => console.warn('[notification-service] Redis connect failed:', err.name));

const repository = createNotificationRepository();
const realtimeHub = createNotificationHub();
const service = createNotificationService({ notificationRepository: repository, realtimeHub });
const app = createApp({
  dbChecker: checkDbReadiness,
  readinessTimeoutMs: env.mongodbReadinessTimeoutMs,
  jwtSecret: env.jwtSecret,
  tokenRevocationStore,
  notificationService: service,
});
const consumer = createKafkaEventConsumer({
  brokers: env.kafkaBrokers,
  clientId: env.kafkaClientId,
  groupId: env.kafkaGroupId,
  topics: env.kafkaTopics,
  onEvent: service.handleDomainEvent,
});
consumer.start();

const server = app.listen(env.port, '0.0.0.0', () => {
  console.log(
    `[notification-service] listening on port ${env.port} (mongoTarget=${sanitizeMongoUri(env.mongodbUri)})`
  );

  connectDb(env.mongodbUri, env.mongodbConnectTimeoutMs, {
    retryIntervalMs: env.mongodbRetryIntervalMs,
    enableRetry: true,
  }).catch((err) => {
    console.warn('[notification-service] Background MongoDB connect error:', err.name);
  });
});
realtimeHub.attach(server, { jwtSecret: env.jwtSecret, tokenRevocationStore });

let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`[notification-service] Received ${signal}. Shutting down.`);
  stopDbConnectionRetries();
  await consumer.stop().catch(() => {});
  realtimeHub.close();

  server.close(async (error) => {
    if (error) {
      console.error('[notification-service] HTTP server shutdown failed:', error.message);
      process.exitCode = 1;
    }
    try {
      await redis
        ?.disconnectRedis()
        .catch((err) => console.warn('[notification-service] Redis disconnect failed:', err.name));
      await disconnectDb();
      process.exit(process.exitCode || 0);
    } catch (dbErr) {
      console.error('[notification-service] Database disconnect failed:', dbErr.name);
      process.exit(1);
    }
  });

  setTimeout(() => {
    process.exit(1);
  }, 10000).unref();
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
