/**
 * Isolated MongoDB Multi-Document Transaction Support Verification Script
 *
 * Demonstrates that the single-node replica set correctly supports ACID multi-document transactions.
 * - Strict Target Validation: Uses resolveAndValidateTarget() to enforce:
 *   1. Required, explicit MONGO_HOST_PORT (no silent fallback).
 *   2. Local loopback host only (127.0.0.1, localhost, ::1).
 *   3. Database must be exactly "labmesh_tx_verify".
 *   4. Rejects conflicting TRANSACTION_VERIFY_MONGODB_URI.
 *   5. Completely ignores application MONGODB_URI.
 * - Pre-Flight Check: Verifies replica set membership (rs0) before executing transactions.
 * - Test 1: Inserts two uniquely identified test documents in a transaction, commits, and verifies both exist.
 * - Test 2: Inserts two different uniquely identified test documents in a transaction, aborts, and verifies neither exists.
 * - Safe Cleanup: Removes ONLY documents created by the current run. Never drops databases or collections.
 */

import fs from 'node:fs';
import mongoose from 'mongoose';
import { resolveAndValidateTarget } from './lib/validate-target.js';

// Load local .env file if present on host machine
if (fs.existsSync('.env')) {
  try {
    process.loadEnvFile('.env');
  } catch {
    // Fallback to process environment
  }
}

// Validate target configuration strictly before attempting any connection
let targetConfig;
try {
  targetConfig = resolveAndValidateTarget(process.env);
} catch (err) {
  console.error(`[tx-verify] FATAL: Target validation failed - ${err.message}`);
  process.exit(1);
}

// Print target configuration safely without exposing credentials or full connection strings
console.log(`[tx-verify] Target Host: ${targetConfig.host}:${targetConfig.port}`);
console.log(`[tx-verify] Target Database: ${targetConfig.dbName}`);

async function run() {
  const runId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const doc1Id = `${runId}_commit_1`;
  const doc2Id = `${runId}_commit_2`;
  const doc3Id = `${runId}_abort_1`;
  const doc4Id = `${runId}_abort_2`;

  let collection;

  try {
    await mongoose.connect(targetConfig.targetUri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });
    console.log('[tx-verify] Connected to MongoDB.');

    // Pre-flight check: Verify target is a replica set member before executing transactions
    const adminDb = mongoose.connection.db.admin();
    const hello = await adminDb.command({ hello: 1 });
    if (!hello.setName) {
      throw new Error(
        'Target MongoDB instance is not a replica set member (setName not present). Multi-document transactions require a replica set.'
      );
    }
    console.log(`[tx-verify] Confirmed replica set membership: ${hello.setName}`);

    collection = mongoose.connection.collection('_transaction_verification_test');

    // Test 1: Commit Multi-Document Transaction (at least two documents)
    console.log('[tx-verify] Running Test 1: Commit Multi-Document Transaction...');
    const session1 = await mongoose.startSession();
    session1.startTransaction();

    await collection.insertOne(
      { _id: doc1Id, runId, testType: 'commit', seq: 1, createdAt: new Date() },
      { session: session1 }
    );
    await collection.insertOne(
      { _id: doc2Id, runId, testType: 'commit', seq: 2, createdAt: new Date() },
      { session: session1 }
    );

    await session1.commitTransaction();
    await session1.endSession();

    const commitDoc1 = await collection.findOne({ _id: doc1Id });
    const commitDoc2 = await collection.findOne({ _id: doc2Id });

    if (!commitDoc1 || !commitDoc2) {
      throw new Error(
        `Commit verification failed: Expected both documents (${doc1Id}, ${doc2Id}) to exist after commit.`
      );
    }
    console.log(
      '[tx-verify] PASS: Multi-document transaction commit verified successfully (2 documents persisted).'
    );

    // Test 2: Abort / Rollback Multi-Document Transaction (at least two documents)
    console.log('[tx-verify] Running Test 2: Abort / Rollback Multi-Document Transaction...');
    const session2 = await mongoose.startSession();
    session2.startTransaction();

    await collection.insertOne(
      { _id: doc3Id, runId, testType: 'abort', seq: 1, createdAt: new Date() },
      { session: session2 }
    );
    await collection.insertOne(
      { _id: doc4Id, runId, testType: 'abort', seq: 2, createdAt: new Date() },
      { session: session2 }
    );

    await session2.abortTransaction();
    await session2.endSession();

    const abortDoc1 = await collection.findOne({ _id: doc3Id });
    const abortDoc2 = await collection.findOne({ _id: doc4Id });

    if (abortDoc1 || abortDoc2) {
      throw new Error(
        `Abort verification failed: One or more documents (${doc3Id}, ${doc4Id}) exist despite transaction rollback.`
      );
    }
    console.log(
      '[tx-verify] PASS: Multi-document transaction rollback verified successfully (0 documents persisted).'
    );

    console.log('[tx-verify] SUCCESS: All multi-document transaction checks passed.');
  } catch (err) {
    console.error('[tx-verify] ERROR:', err.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState === 1 && collection) {
      try {
        console.log('[tx-verify] Cleaning up run-specific test documents...');
        const cleanupResult = await collection.deleteMany({
          _id: { $in: [doc1Id, doc2Id, doc3Id, doc4Id] },
        });
        console.log(
          `[tx-verify] Cleanup completed (${cleanupResult.deletedCount} documents deleted). Database and collections preserved.`
        );
      } catch (cleanupErr) {
        console.error('[tx-verify] Cleanup warning:', cleanupErr.message);
      }
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }

    if (process.exitCode && process.exitCode !== 0) {
      process.exit(process.exitCode);
    }
  }
}

run();
