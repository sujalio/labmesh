import { Kafka } from 'kafkajs';
export function createKafkaEventConsumer({
  brokers,
  clientId,
  groupId,
  topics,
  onEvent,
  logger = console,
}) {
  const c = new Kafka({ brokers, clientId }).consumer({ groupId });
  let started = false;
  return {
    async start() {
      if (started) return;
      started = true;
      try {
        await c.connect();
        for (const topic of topics) await c.subscribe({ topic, fromBeginning: false });
        await c.run({
          eachMessage: async ({ topic, message }) => {
            try {
              await onEvent(JSON.parse(message.value?.toString() || ''), { topic });
            } catch (e) {
              logger.warn?.(
                { event: 'kafka_message_skipped', topic, error: e.name },
                'Malformed event skipped'
              );
            }
          },
        });
      } catch (e) {
        started = false;
        logger.warn?.(
          { event: 'kafka_consumer_start_failed', error: e.name },
          'Kafka consumer unavailable'
        );
      }
    },
    async stop() {
      if (started) {
        started = false;
        await c.disconnect();
      }
    },
  };
}
