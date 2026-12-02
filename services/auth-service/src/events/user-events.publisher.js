import { randomUUID } from 'node:crypto';
export function createUserEventsPublisher({ producer, topic = 'user-events', logger }) {
  async function publish(eventType, data, userId) {
    try {
      await producer.send({
        topic,
        messages: [
          {
            key: String(userId),
            value: JSON.stringify({
              eventId: randomUUID(),
              eventType,
              eventVersion: 1,
              occurredAt: new Date().toISOString(),
              source: 'auth-service',
              data,
            }),
          },
        ],
      });
    } catch (error) {
      logger?.warn(
        { event: 'kafka_publish_failed', eventType, errName: error.name },
        'User event publish failed'
      );
    }
  }
  return {
    publishUserCreated: (user) =>
      publish('USER_CREATED', { userId: user.id, email: user.email, role: user.role }, user.id),
    publishUserRoleUpdated: ({ user, actorUserId }) =>
      publish(
        'USER_ROLE_UPDATED',
        { userId: user.id, actorUserId: String(actorUserId), role: user.role },
        user.id
      ),
  };
}
