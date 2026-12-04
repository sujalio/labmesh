import { Kafka } from 'kafkajs';

export function createKafkaProducer({ brokers, clientId }) {
  const kafka = new Kafka({ clientId, brokers, connectionTimeout: 5000, retry: { retries: 2 } });
  const producer = kafka.producer({ allowAutoTopicCreation: false });
  return { producer, connect: () => producer.connect(), disconnect: () => producer.disconnect() };
}
