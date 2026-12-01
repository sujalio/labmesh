/**
 * Read-only verification of authenticated MongoDB access on the published
 * localhost port. Reads local credentials without ever printing their values.
 */

import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import mongoose from 'mongoose';

const { MongoClient } = mongoose.mongo;

function loadLocalEnv() {
  const values = new Map();
  for (const line of readFileSync(new URL('../../.env', import.meta.url), 'utf8').split(/\r?\n/)) {
    const separator = line.indexOf('=');
    if (separator < 1 || line.trimStart().startsWith('#')) continue;
    values.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  return values;
}

const localEnv = loadLocalEnv();

function required(name) {
  const value = process.env[name] || localEnv.get(name);
  if (!value) throw new Error(`Missing required variable: ${name}`);
  return value;
}

const host = `127.0.0.1:${required('MONGO_HOST_PORT')}`;
const accounts = [
  ['labmesh_auth', 'labmesh_auth_user', 'MONGO_AUTH_PASSWORD'],
  ['labmesh_requests', 'labmesh_request_user', 'MONGO_REQUEST_PASSWORD'],
  ['labmesh_resources', 'labmesh_resource_user', 'MONGO_RESOURCE_PASSWORD'],
  ['labmesh_scheduler', 'labmesh_scheduler_user', 'MONGO_SCHEDULER_PASSWORD'],
  ['labmesh_jobs', 'labmesh_job_user', 'MONGO_JOB_PASSWORD'],
  ['labmesh_notifications', 'labmesh_notification_user', 'MONGO_NOTIFICATION_PASSWORD'],
  ['labmesh_audit', 'labmesh_audit_user', 'MONGO_AUDIT_PASSWORD'],
];

function uri(database, username, password) {
  return `mongodb://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}/${database}?authSource=${database}&directConnection=true`;
}

async function withClient(connectionString, check) {
  const client = new MongoClient(connectionString, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    await check(client);
  } finally {
    await client.close();
  }
}

async function expectUnauthorized(action, label) {
  try {
    await action();
  } catch (error) {
    if (error.code === 13 || error.codeName === 'Unauthorized') return;
    throw error;
  }
  throw new Error(`${label} was allowed unexpectedly`);
}

async function main() {
  await withClient(`mongodb://${host}/labmesh_auth?directConnection=true`, async (client) => {
    await expectUnauthorized(
      () => client.db('labmesh_auth').command({ listCollections: 1, nameOnly: true }),
      'Unauthenticated database listing'
    );
    console.log('[verify-auth] PASS: unauthenticated listing denied');
  });

  const rootName = required('MONGO_INITDB_ROOT_USERNAME');
  await withClient(
    uri('admin', rootName, required('MONGO_INITDB_ROOT_PASSWORD')),
    async (client) => {
      const userInfo = await client.db('admin').command({ usersInfo: rootName });
      const rootUser = userInfo.users?.[0];
      if (!rootUser?.roles.some((role) => role.role === 'root' && role.db === 'admin')) {
        throw new Error('Admin account is missing its root role');
      }
      console.log('[verify-auth] PASS: admin account authenticated with root role');
    }
  );

  for (let i = 0; i < accounts.length; i += 1) {
    const [database, username, passwordVariable] = accounts[i];
    const [otherDatabase] = accounts[(i + 1) % accounts.length];
    await withClient(uri(database, username, required(passwordVariable)), async (client) => {
      await client.db(database).command({ listCollections: 1, nameOnly: true });
      await expectUnauthorized(
        () => client.db(otherDatabase).command({ listCollections: 1, nameOnly: true }),
        `${username} listing ${otherDatabase}`
      );
      console.log(`[verify-auth] PASS: ${username} can list only ${database}`);
    });
  }
}

main().catch((error) => {
  console.error(
    `[verify-auth] FAIL: ${error.name || 'Error'}${error.codeName ? ` (${error.codeName})` : ''}`
  );
  process.exitCode = 1;
});
