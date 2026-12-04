import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDomainEventsPublisher } from '../src/events/domain-events.publisher.js';

describe('Resource domain event publisher', () => {
  it('publishes the shared envelope to the configured pre-provisioned topic', async () => {
    let sent;
    const publisher = createDomainEventsPublisher({
      topic: 'resource-events',
      producer: {
        send: async (message) => {
          sent = message;
        },
      },
    });
    const event = await publisher.publish('RESOURCE_CREATED', {
      entityType: 'resource',
      entityId: 'r1',
      actorUserId: 'u1',
    });
    assert.equal(sent.topic, 'resource-events');
    assert.equal(sent.messages[0].key, 'r1');
    assert.deepEqual(JSON.parse(sent.messages[0].value), event);
    assert.deepEqual(Object.keys(event), [
      'eventId',
      'eventType',
      'eventVersion',
      'occurredAt',
      'source',
      'data',
    ]);
    assert.equal(event.eventType, 'RESOURCE_CREATED');
    assert.equal(event.eventVersion, 1);
    assert.equal(event.source, 'resource-service');
    assert.equal(event.data.entityType, 'resource');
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
    assert.equal(await publisher.publish('RESOURCE_CREATED', { entityId: 'r1' }), null);
  });
});
