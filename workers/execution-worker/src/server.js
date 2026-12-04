import app from './app.js';
import { loadEnv } from './config/env.js';
import { runTask } from './executor.js';
import { createJobServiceClient } from './clients/job-service.client.js';
import { createRabbitMqConsumer, createTaskMessageHandler } from './infra/rabbitmq.consumer.js';

const env = loadEnv();
const port = env.port;
const consumer = env.rabbitmqUrl
  ? createRabbitMqConsumer({
      url: env.rabbitmqUrl,
      prefetch: env.prefetch,
      handler: createTaskMessageHandler({
        executeTask: runTask,
        jobServiceClient: createJobServiceClient({
          baseUrl: env.jobServiceUrl,
          token: env.internalServiceToken,
          timeoutMs: env.callbackTimeoutMs,
        }),
        logger: console,
      }),
      logger: console,
    })
  : null;

const server = app.listen(port, '0.0.0.0', () => {
  console.log('execution-worker listening on port ' + port);
  consumer
    ?.start()
    .catch((error) => console.error('RabbitMQ consumer startup failed:', error.message));
});

async function shutdown() {
  await consumer?.stop();
  server.close((error) => {
    if (error) {
      console.error('HTTP server shutdown failed:', error.message);
      process.exitCode = 1;
    }
    process.exit(process.exitCode || 0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
