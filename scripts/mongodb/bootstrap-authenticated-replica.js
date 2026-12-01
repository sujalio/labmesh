/* global sleep, load */

/**
 * Run from the mongodb-init container after MongoDB passes its authenticated
 * health check. Works with an empty, prepared volume or an existing rs0 volume.
 * Never drops databases or changes existing users.
 */

const admin = db.getSiblingDB('admin');
const required = [
  'MONGO_INITDB_ROOT_USERNAME',
  'MONGO_INITDB_ROOT_PASSWORD',
  'MONGO_AUTH_PASSWORD',
  'MONGO_REQUEST_PASSWORD',
  'MONGO_RESOURCE_PASSWORD',
  'MONGO_SCHEDULER_PASSWORD',
  'MONGO_JOB_PASSWORD',
  'MONGO_NOTIFICATION_PASSWORD',
  'MONGO_AUDIT_PASSWORD',
];
const placeholders = new Set([
  'change_me',
  'changeme',
  'replace_me',
  'replaceme',
  'your_password',
  'password',
  'example',
  'todo',
  'secret',
]);

for (const name of required) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`${name} is missing or empty; replica set was not changed`);
  }
  const normalized = value.trim().toLowerCase();
  if (
    name.endsWith('_PASSWORD') &&
    (placeholders.has(normalized) || (normalized.startsWith('<') && normalized.endsWith('>')))
  ) {
    throw new Error(`${name} is a placeholder; replica set was not changed`);
  }
}

if (
  admin.auth(process.env.MONGO_INITDB_ROOT_USERNAME, process.env.MONGO_INITDB_ROOT_PASSWORD)?.ok !==
  1
) {
  throw new Error('Admin authentication failed; replica set was not changed');
}

let status;
try {
  status = admin.runCommand({ replSetGetStatus: 1 });
} catch (error) {
  if (error.code !== 94 && error.codeName !== 'NotYetInitialized') throw error;
  status = { ok: 0, code: 94 };
}

if (status.ok === 1) {
  if (status.set !== 'rs0') throw new Error(`Expected rs0, found ${status.set}`);
  print('[init] Replica set rs0 already initialized.');
} else if (status.code === 94 || status.codeName === 'NotYetInitialized') {
  print('[init] Initiating fresh single-node replica set rs0.');
  const result = admin.runCommand({
    replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: 'mongodb:27017' }] },
  });
  if (result.ok !== 1) throw new Error(`rs0 initialization failed: ${JSON.stringify(result)}`);
} else {
  throw new Error(`Could not determine replica set state: ${JSON.stringify(status)}`);
}

let primary = false;
for (let attempt = 0; attempt < 90; attempt += 1) {
  try {
    const hello = admin.runCommand({ hello: 1 });
    if (hello.isWritablePrimary === true && hello.setName === 'rs0') {
      primary = true;
      break;
    }
  } catch (error) {
    if (attempt === 89) throw error;
  }
  sleep(1000);
}
if (!primary) throw new Error('Replica set rs0 did not elect a primary within 90 seconds');

print('[init] Replica set rs0 is primary; checking service users.');
load('/scripts/mongodb/init-databases-and-users.js');
