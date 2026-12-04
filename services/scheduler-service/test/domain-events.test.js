import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDomainEventsPublisher } from '../src/events/domain-events.publisher.js';

describe('Scheduler domain event publisher', () => {
  it('publishes the shared envelope to the configured pre-provisioned topic', async () => {
    let sent;
    const publisher = createDomainEventsPublisher({
      topic: 'request-events',
      producer: {
        send: async (message) => {
          sent = message;
        },
      },
    });
    const event = await publisher.publish('RESERVATION_CONFIRMED', {
      entityType: 'reservation',
      entityId: 'v1',
      userId: 'u1',
    });
    assert.equal(sent.topic, 'request-events');
    assert.equal(sent.messages[0].key, 'v1');
    assert.deepEqual(JSON.parse(sent.messages[0].value), event);
    assert.deepEqual(Object.keys(event), [
      'eventId',
      'eventType',
      'eventVersion',
      'occurredAt',
      'source',
      'data',
    ]);
    assert.equal(event.eventType, 'RESERVATION_CONFIRMED');
    assert.equal(event.eventVersion, 1);
    assert.equal(event.source, 'scheduler-service');
    assert.equal(event.data.entityType, 'reservation');
    assert.ok(Number.isFinite(Date.parse(event.occurredAt)));
  });
  it('treats broker failure as best effort', async () => {
    const publisher = createDomainEventsPublisher({
      producer: {
        send: async () => {
          throw new Error('offline');
        },
      },
    });
    assert.equal(await publisher.publish('RESERVATION_CONFIRMED', { entityId: 'v1' }), null);
  });
});
