import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTokenRevocationStore } from '../src/infra/token-revocation.store.js';

describe('token revocation store', () => {
  it('checks the shared auth access-revocation key and maps Redis failures', async () => {
    let key;
    const store = createTokenRevocationStore({
      exists: async (value) => ((key = value), 1),
    });
    assert.equal(await store.isAccessTokenRevoked('jti-example'), true);
    assert.equal(key, 'auth:revoked:access:jti-example');

    const unavailable = createTokenRevocationStore({
      exists: async () => {
        throw new Error('offline');
      },
    });
    await assert.rejects(unavailable.isAccessTokenRevoked('jti-example'), (error) => {
      assert.equal(error.code, 'AUTH_STORE_UNAVAILABLE');
      assert.equal(error.statusCode, 503);
      return true;
    });
  });
});
