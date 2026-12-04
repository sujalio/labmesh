import { randomUUID } from 'node:crypto';

export function createDomainEventsPublisher({ producer, topic = 'request-events', logger }) {
  return {
    async publish(eventType, data) {
      const event = {
        eventId: randomUUID(),
        eventType,
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        source: 'scheduler-service',
        data,
      };
      try {
        await producer.send({
          topic,
          messages: [
            {
              key: String(data.entityId || data.userId || event.eventId),
              value: JSON.stringify(event),
            },
          ],
        });
        return event;
      } catch (error) {
        logger?.warn(
          { event: 'kafka_publish_failed', eventType, errName: error.name },
          'Domain event publish failed'
        );
        return null;
      }
    },
  };
}
