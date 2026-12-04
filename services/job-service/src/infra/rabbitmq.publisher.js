import amqp from 'amqplib';
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';

export function sanitizeRabbitMqUrl(value) {
  try {
    const url = new URL(value);
    if (url.password) url.password = '***';
    if (url.username) url.username = '***';
    return url.toString();
  } catch {
    return '';
  }
}

export function createRabbitMqPublisher({
  url,
  exchange = 'labmesh.jobs.direct',
  logger = console,
}) {
  let connection;
  let channel;
  let connecting;
  async function connect() {
    if (!url) return;
    if (channel) return channel;
    if (connecting) return connecting;
    connecting = (async () => {
      try {
        connection = await amqp.connect(url);
        connection.on('close', () => {
          connection = undefined;
          channel = undefined;
        });
        channel = await connection.createConfirmChannel();
        await channel.checkExchange(exchange);
        return channel;
      } catch (error) {
        logger.warn(
          `[job-service] RabbitMQ connect failed (${sanitizeRabbitMqUrl(url)}): ${error.message}`
        );
        throw error;
      } finally {
        connecting = undefined;
      }
    })();
    return connecting;
  }
  async function publish(routingKey, payload) {
    const active = channel || (await connect());
    if (!active) throw new Error('RabbitMQ is not configured');
    return new Promise((resolve, reject) =>
      active.publish(
        exchange,
        routingKey,
        Buffer.from(JSON.stringify(payload)),
        { persistent: true, contentType: 'application/json' },
        (error) => (error ? reject(error) : resolve(true))
      )
    );
  }
  return {
    connect: () => connect().catch(() => undefined),
    publishExecuteJob: (payload) => publish('job.execute', payload),
    publishRetryJob: (payload) => publish('job.retry', payload),
    publishCancelJob: (payload) => publish('job.cancel', payload),
    async close() {
      try {
        await channel?.close();
      } catch {}
      try {
        await connection?.close();
      } catch {}
      channel = undefined;
      connection = undefined;
    },
  };
}
