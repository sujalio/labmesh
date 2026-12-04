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
import { createKafkaProducer } from './infra/kafka.producer.js';
import { createDomainEventsPublisher } from './events/domain-events.publisher.js';
import { createRabbitMqPublisher } from './infra/rabbitmq.publisher.js';
import './models/job.model.js';

const env = loadEnv();
const redis = env.redisUrl ? createRedisClient(env.redisUrl) : null;
const tokenRevocationStore = redis ? createTokenRevocationStore(redis) : undefined;
if (redis)
  redis
    .connectRedis()
    .catch((err) => console.warn('[job-service] Redis connect failed:', err.name));
const jobQueue = createRabbitMqPublisher({
  url: env.rabbitmqUrl,
  exchange: env.rabbitmqExchange,
  logger: console,
});
jobQueue.connect();
const kafka = createKafkaProducer({ brokers: env.kafkaBrokers, clientId: env.kafkaClientId });
const eventPublisher = createDomainEventsPublisher({
  producer: kafka.producer,
  topic: env.kafkaTopic,
  logger: console,
});
kafka
  .connect()
  .catch((err) => console.warn('[job-service] Kafka producer connect failed:', err.name));

const app = createApp({
  dbChecker: checkDbReadiness,
  readinessTimeoutMs: env.mongodbReadinessTimeoutMs,
  jwtSecret: env.jwtSecret,
  tokenRevocationStore,
  executionWorkerUrl: env.executionWorkerUrl,
  workerRequestTimeoutMs: env.workerRequestTimeoutMs,
  eventPublisher,
  jobQueue,
  internalServiceToken: env.internalServiceToken,
});

const server = app.listen(env.port, '0.0.0.0', () => {
  console.log(
    `[job-service] listening on port ${env.port} (mongoTarget=${sanitizeMongoUri(env.mongodbUri)})`
  );

  connectDb(env.mongodbUri, env.mongodbConnectTimeoutMs, {
    retryIntervalMs: env.mongodbRetryIntervalMs,
    enableRetry: true,
  }).catch((err) => {
    console.warn('[job-service] Background MongoDB connect error:', err.name);
  });
});

let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`[job-service] Received ${signal}. Shutting down.`);
  stopDbConnectionRetries();

  server.close(async (error) => {
    if (error) {
      console.error('[job-service] HTTP server shutdown failed:', error.message);
      process.exitCode = 1;
    }
    try {
      await kafka
        .disconnect()
        .catch((err) => console.warn('[job-service] Kafka disconnect failed:', err.name));
      await jobQueue.close();
      await redis
        ?.disconnectRedis()
        .catch((err) => console.warn('[job-service] Redis disconnect failed:', err.name));
      await disconnectDb();
      process.exit(process.exitCode || 0);
    } catch (dbErr) {
      console.error('[job-service] Database disconnect failed:', dbErr.name);
      process.exit(1);
    }
  });

  setTimeout(() => {
    process.exit(1);
  }, 10000).unref();
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
