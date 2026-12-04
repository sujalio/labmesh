import { Kafka } from 'kafkajs';
export function createKafkaEventConsumer({
  brokers,
  clientId,
  groupId,
  topics,
  onEvent,
  logger = console,
}) {
  const kafka = new Kafka({ brokers, clientId }),
    consumer = kafka.consumer({ groupId });
  let started = false;
  return {
    async start() {
      if (started) return;
      started = true;
      try {
        await consumer.connect();
        for (const topic of topics) await consumer.subscribe({ topic, fromBeginning: false });
        await consumer.run({
          eachMessage: async ({ topic, message }) => {
            try {
              const event = JSON.parse(message.value?.toString() || '');
              await onEvent(event, { topic });
            } catch (err) {
              logger.warn?.(
                { event: 'kafka_message_skipped', topic, error: err.name },
                'Malformed event skipped'
              );
            }
          },
        });
      } catch (err) {
        started = false;
        logger.warn?.(
          { event: 'kafka_consumer_start_failed', error: err.name },
          'Kafka consumer unavailable'
        );
      }
    },
    async stop() {
      if (started) {
        started = false;
        await consumer.disconnect();
      }
    },
  };
}
