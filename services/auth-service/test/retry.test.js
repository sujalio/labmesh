import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  connectDb,
  stopDbConnectionRetries,
  isRetryActive,
  checkDbReadiness,
  resetConnectionState,
} from '../src/db/connection.js';

describe('MongoDB Connection Retry Logic', () => {
  beforeEach(async () => {
    await resetConnectionState();
  });

  afterEach(async () => {
    await resetConnectionState();
  });

  it('schedules retry and reports not ready when initial connection is unreachable', async () => {
    // Port 27099 is chosen as an unreachable dummy port
    const unreachableUri = 'mongodb://127.0.0.1:27099/retry_test?directConnection=true';

    const connected = await connectDb(unreachableUri, 100, {
      enableRetry: true,
      retryIntervalMs: 200,
    });

    assert.equal(connected, false, 'Initial connection attempt should return false');
    assert.equal(isRetryActive(), true, 'Retry loop should be active after initial failure');

    const readiness = await checkDbReadiness(100);
    assert.equal(readiness.ready, false);
    assert.equal(readiness.reason, 'Database is not connected');

    // Clean up
    stopDbConnectionRetries();
    assert.equal(isRetryActive(), false, 'Retry should be inactive after stopDbConnectionRetries');
  });

  it('stops retries and clears timer when stopDbConnectionRetries is called', async () => {
    const unreachableUri = 'mongodb://127.0.0.1:27099/retry_test?directConnection=true';

    await connectDb(unreachableUri, 100, {
      enableRetry: true,
      retryIntervalMs: 500,
    });

    assert.equal(isRetryActive(), true);

    stopDbConnectionRetries();

    assert.equal(isRetryActive(), false);

    // Verify readiness remains false and no new timers fire
    const readiness = await checkDbReadiness(100);
    assert.equal(readiness.ready, false);
  });

  it('prevents new connection attempts once shutdown has begun', async () => {
    stopDbConnectionRetries();

    const unreachableUri = 'mongodb://127.0.0.1:27099/retry_test?directConnection=true';
    const connected = await connectDb(unreachableUri, 100, {
      enableRetry: true,
      retryIntervalMs: 100,
    });

    assert.equal(connected, false);
    assert.equal(isRetryActive(), false, 'No retry should be scheduled after shutdown');
  });
});
