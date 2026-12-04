import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createResourceLock } from '../src/infra/resource-lock.js';

describe('Scheduler resource lock', () => {
  it('acquires a per-resource lock with NX and PX and releases it atomically', async () => {
    const calls = [];
    const lock = createResourceLock(
      {
        set: async (...args) => (calls.push(['set', ...args]), 'OK'),
        eval: async (...args) => (calls.push(['eval', ...args]), 1),
      },
      { ttlMs: 1234 }
    );
    assert.equal(await lock.withResourceLock('resource-1', async () => 'value'), 'value');
    assert.equal(calls[0][0], 'set');
    assert.equal(calls[0][1], 'scheduler:lock:resource:resource-1');
    assert.equal(calls[0][3], 'PX');
    assert.equal(calls[0][4], 1234);
    assert.equal(calls[0][5], 'NX');
    assert.equal(calls[1][0], 'eval');
    assert.match(calls[1][1], /redis\.call\("get"/);
  });

  it('retries contention and succeeds when the lock becomes available', async () => {
    let attempts = 0;
    const lock = createResourceLock(
      {
        set: async () => (++attempts === 1 ? null : 'OK'),
        eval: async () => 1,
      },
      { retryCount: 1, retryDelayMs: 0 }
    );
    await lock.withResourceLock('resource-1', async () => undefined);
    assert.equal(attempts, 2);
  });

  it('returns a conflict after exhausting retries', async () => {
    const lock = createResourceLock({ set: async () => null }, { retryCount: 1, retryDelayMs: 0 });
    await assert.rejects(
      lock.withResourceLock('resource-1', async () => undefined),
      (error) => {
        assert.equal(error.code, 'RESOURCE_LOCK_CONFLICT');
        assert.equal(error.statusCode, 409);
        return true;
      }
    );
  });

  it('maps Redis command failures to a lock-store error', async () => {
    const lock = createResourceLock({
      set: async () => {
        throw new Error('offline');
      },
    });
    await assert.rejects(
      lock.withResourceLock('resource-1', async () => undefined),
      (error) => {
        assert.equal(error.code, 'LOCK_STORE_UNAVAILABLE');
        assert.equal(error.statusCode, 503);
        return true;
      }
    );
  });

  it('runs atomic release even when the protected callback throws', async () => {
    let released = false;
    const lock = createResourceLock({
      set: async () => 'OK',
      eval: async () => {
        released = true;
        return 1;
      },
    });
    await assert.rejects(
      lock.withResourceLock('resource-1', async () => {
        throw new Error('fail');
      }),
      /fail/
    );
    assert.equal(released, true);
  });
});
