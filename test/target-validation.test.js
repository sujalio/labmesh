import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveAndValidateTarget, REQUIRED_TEST_DB } from '../scripts/lib/validate-target.js';

describe('Transaction Target Validation (resolveAndValidateTarget)', () => {
  it('requires an explicitly configured MONGO_HOST_PORT and rejects missing or empty values', () => {
    assert.throws(
      () => resolveAndValidateTarget({}),
      /Missing required environment variable: MONGO_HOST_PORT/
    );

    assert.throws(
      () => resolveAndValidateTarget({ MONGO_HOST_PORT: '' }),
      /Missing required environment variable: MONGO_HOST_PORT/
    );

    assert.throws(
      () => resolveAndValidateTarget({ MONGO_HOST_PORT: '   ' }),
      /Missing required environment variable: MONGO_HOST_PORT/
    );
  });

  it('rejects invalid or non-integer MONGO_HOST_PORT values', () => {
    assert.throws(
      () => resolveAndValidateTarget({ MONGO_HOST_PORT: 'invalid' }),
      /Invalid MONGO_HOST_PORT "invalid"/
    );

    assert.throws(
      () => resolveAndValidateTarget({ MONGO_HOST_PORT: '27018.5' }),
      /Invalid MONGO_HOST_PORT "27018.5"/
    );

    assert.throws(
      () => resolveAndValidateTarget({ MONGO_HOST_PORT: '27018abc' }),
      /Invalid MONGO_HOST_PORT "27018abc"/
    );

    assert.throws(
      () => resolveAndValidateTarget({ MONGO_HOST_PORT: '0' }),
      /Invalid MONGO_HOST_PORT "0"/
    );

    assert.throws(
      () => resolveAndValidateTarget({ MONGO_HOST_PORT: '-27017' }),
      /Invalid MONGO_HOST_PORT "-27017"/
    );

    assert.throws(
      () => resolveAndValidateTarget({ MONGO_HOST_PORT: '70000' }),
      /Invalid MONGO_HOST_PORT "70000"/
    );
  });

  it('constructs safe loopback target with configured port and exact test database', () => {
    const target = resolveAndValidateTarget({ MONGO_HOST_PORT: '27018' });

    assert.equal(target.port, 27018);
    assert.equal(target.host, '127.0.0.1');
    assert.equal(target.dbName, REQUIRED_TEST_DB);
    assert.equal(
      target.targetUri,
      'mongodb://127.0.0.1:27018/labmesh_tx_verify?directConnection=true'
    );
  });

  it('completely ignores application MONGODB_URI', () => {
    const target = resolveAndValidateTarget({
      MONGO_HOST_PORT: '27018',
      MONGODB_URI: 'mongodb://remote-db.production:27017/labmesh_auth',
    });

    assert.equal(target.port, 27018);
    assert.equal(target.host, '127.0.0.1');
    assert.equal(target.dbName, REQUIRED_TEST_DB);
    assert.equal(
      target.targetUri,
      'mongodb://127.0.0.1:27018/labmesh_tx_verify?directConnection=true'
    );
  });

  it('accepts valid TRANSACTION_VERIFY_MONGODB_URI matching loopback, port, and exact database', () => {
    const validLoopbackHosts = ['127.0.0.1', 'localhost', '[::1]'];
    for (const host of validLoopbackHosts) {
      const explicitUri = `mongodb://${host}:27018/labmesh_tx_verify?directConnection=true`;
      const target = resolveAndValidateTarget({
        MONGO_HOST_PORT: '27018',
        TRANSACTION_VERIFY_MONGODB_URI: explicitUri,
      });

      assert.equal(target.port, 27018);
      assert.equal(target.dbName, REQUIRED_TEST_DB);
      assert.equal(target.targetUri, explicitUri);
    }
  });

  it('rejects TRANSACTION_VERIFY_MONGODB_URI targeting non-loopback hosts or remote IPs', () => {
    assert.throws(
      () =>
        resolveAndValidateTarget({
          MONGO_HOST_PORT: '27018',
          TRANSACTION_VERIFY_MONGODB_URI: 'mongodb://mongo.example.com:27018/labmesh_tx_verify',
        }),
      /Target must be a local loopback address/
    );

    assert.throws(
      () =>
        resolveAndValidateTarget({
          MONGO_HOST_PORT: '27018',
          TRANSACTION_VERIFY_MONGODB_URI: 'mongodb://192.168.1.100:27018/labmesh_tx_verify',
        }),
      /Target must be a local loopback address/
    );

    assert.throws(
      () =>
        resolveAndValidateTarget({
          MONGO_HOST_PORT: '27018',
          TRANSACTION_VERIFY_MONGODB_URI: 'mongodb://mongodb:27018/labmesh_tx_verify',
        }),
      /Target must be a local loopback address/
    );
  });

  it('rejects TRANSACTION_VERIFY_MONGODB_URI when port conflicts with MONGO_HOST_PORT', () => {
    assert.throws(
      () =>
        resolveAndValidateTarget({
          MONGO_HOST_PORT: '27018',
          TRANSACTION_VERIFY_MONGODB_URI: 'mongodb://127.0.0.1:27017/labmesh_tx_verify',
        }),
      /conflicts with configured MONGO_HOST_PORT \(27018\)/
    );

    assert.throws(
      () =>
        resolveAndValidateTarget({
          MONGO_HOST_PORT: '27018',
          TRANSACTION_VERIFY_MONGODB_URI: 'mongodb://127.0.0.1/labmesh_tx_verify',
        }),
      /conflicts with configured MONGO_HOST_PORT \(27018\)/
    );
  });

  it('rejects TRANSACTION_VERIFY_MONGODB_URI when database is not exactly labmesh_tx_verify', () => {
    assert.throws(
      () =>
        resolveAndValidateTarget({
          MONGO_HOST_PORT: '27018',
          TRANSACTION_VERIFY_MONGODB_URI: 'mongodb://127.0.0.1:27018/labmesh_auth',
        }),
      /Target database must be exactly "labmesh_tx_verify"/
    );

    assert.throws(
      () =>
        resolveAndValidateTarget({
          MONGO_HOST_PORT: '27018',
          TRANSACTION_VERIFY_MONGODB_URI: 'mongodb://127.0.0.1:27018/labmesh_tx_verify_other',
        }),
      /Target database must be exactly "labmesh_tx_verify"/
    );

    assert.throws(
      () =>
        resolveAndValidateTarget({
          MONGO_HOST_PORT: '27018',
          TRANSACTION_VERIFY_MONGODB_URI: 'mongodb://127.0.0.1:27018/admin',
        }),
      /Target database must be exactly "labmesh_tx_verify"/
    );
  });

  it('rejects malformed or invalid protocol URIs', () => {
    assert.throws(
      () =>
        resolveAndValidateTarget({
          MONGO_HOST_PORT: '27018',
          TRANSACTION_VERIFY_MONGODB_URI: 'http://127.0.0.1:27018/labmesh_tx_verify',
        }),
      /Must be "mongodb:"/
    );

    assert.throws(
      () =>
        resolveAndValidateTarget({
          MONGO_HOST_PORT: '27018',
          TRANSACTION_VERIFY_MONGODB_URI: 'not-a-valid-uri',
        }),
      /Invalid TRANSACTION_VERIFY_MONGODB_URI format/
    );
  });
});
