import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDomainEventsPublisher } from '../src/events/domain-events.publisher.js';

describe('Job domain event publisher', () => {
  it('publishes the shared envelope to the configured pre-provisioned topic', async () => {
    let sent;
    const publisher = createDomainEventsPublisher({
      topic: 'job-events',
      producer: {
        send: async (message) => {
          sent = message;
        },
      },
    });
    const event = await publisher.publish('JOB_SUBMITTED', {
      entityType: 'job',
      entityId: 'j1',
      userId: 'u1',
    });
    assert.equal(sent.topic, 'job-events');
    assert.equal(sent.messages[0].key, 'j1');
    assert.deepEqual(JSON.parse(sent.messages[0].value), event);
    assert.deepEqual(Object.keys(event), [
      'eventId',
      'eventType',
      'eventVersion',
      'occurredAt',
      'source',
      'data',
    ]);
    assert.equal(event.eventType, 'JOB_SUBMITTED');
    assert.equal(event.eventVersion, 1);
    assert.equal(event.source, 'job-service');
    assert.equal(event.data.entityType, 'job');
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
    assert.equal(await publisher.publish('JOB_SUBMITTED', { entityId: 'j1' }), null);
  });
});
