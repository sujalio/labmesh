/**
 * Idempotent MongoDB Least-Privilege Service User Initialization Script (Phase 3B1)
 *
 * Designed to run inside `mongosh` against an administrative connection.
 * Creates one least-privilege `readWrite` user in each of the seven logical
 * service databases. Never drops databases, removes users, modifies existing
 * users, grants cross-database privileges, or creates a worker user.
 *
 * Atomicity Note:
 * Creating seven users across seven databases is NOT a single atomic transaction.
 * If a failure occurs partway through, previously created users remain in place.
 * A safe rerun preflights existing users, skips those with matching roles
 * ("already exists"), and creates only the remaining users.
 *
 * Required environment variables (supplied at runtime, never committed):
 *   MONGO_AUTH_PASSWORD
 *   MONGO_REQUEST_PASSWORD
 *   MONGO_RESOURCE_PASSWORD
 *   MONGO_SCHEDULER_PASSWORD
 *   MONGO_JOB_PASSWORD
 *   MONGO_NOTIFICATION_PASSWORD
 *   MONGO_AUDIT_PASSWORD
 */

const SERVICE_DB_USERS = [
  { db: 'labmesh_auth', user: 'labmesh_auth_user', envVar: 'MONGO_AUTH_PASSWORD' },
  { db: 'labmesh_requests', user: 'labmesh_request_user', envVar: 'MONGO_REQUEST_PASSWORD' },
  { db: 'labmesh_resources', user: 'labmesh_resource_user', envVar: 'MONGO_RESOURCE_PASSWORD' },
  { db: 'labmesh_scheduler', user: 'labmesh_scheduler_user', envVar: 'MONGO_SCHEDULER_PASSWORD' },
  { db: 'labmesh_jobs', user: 'labmesh_job_user', envVar: 'MONGO_JOB_PASSWORD' },
  {
    db: 'labmesh_notifications',
    user: 'labmesh_notification_user',
    envVar: 'MONGO_NOTIFICATION_PASSWORD',
  },
  { db: 'labmesh_audit', user: 'labmesh_audit_user', envVar: 'MONGO_AUDIT_PASSWORD' },
];

const PLACEHOLDER_VALUES = new Set([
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

function isPlaceholderPassword(value) {
  const normalized = value.trim().toLowerCase();
  if (PLACEHOLDER_VALUES.has(normalized)) return true;
  if (normalized.startsWith('<') && normalized.endsWith('>')) return true;
  return false;
}

function hasExactExpectedRole(existingUser, targetDbName) {
  if (!existingUser || !Array.isArray(existingUser.roles)) return false;
  return (
    existingUser.roles.length === 1 &&
    existingUser.roles[0].role === 'readWrite' &&
    existingUser.roles[0].db === targetDbName
  );
}

// 1. Validate all 7 password environment variables before touching MongoDB
const invalidVars = [];
for (const entry of SERVICE_DB_USERS) {
  const raw = process.env[entry.envVar];
  if (!raw || raw.trim() === '') {
    invalidVars.push(`${entry.envVar} (missing or empty)`);
  } else if (isPlaceholderPassword(raw)) {
    invalidVars.push(`${entry.envVar} (placeholder value rejected)`);
  }
}

if (invalidVars.length > 0) {
  throw new Error(
    `Password validation failed for: ${invalidVars.join(', ')}. Aborting without changes.`
  );
}

// 2. Preflight all 7 mapped users and their roles before creating any new user
const preflightPlan = [];
const conflicts = [];

for (const entry of SERVICE_DB_USERS) {
  const targetDb = db.getSiblingDB(entry.db);
  const existingUser = targetDb.getUser(entry.user);

  if (existingUser) {
    if (hasExactExpectedRole(existingUser, entry.db)) {
      preflightPlan.push({ entry, action: 'skip' });
    } else {
      const actualRoles = JSON.stringify(existingUser.roles || []);
      conflicts.push(
        `${entry.user}@${entry.db} has roles ${actualRoles}, expected [{"role":"readWrite","db":"${entry.db}"}]`
      );
    }
  } else {
    preflightPlan.push({ entry, action: 'create' });
  }
}

if (conflicts.length > 0) {
  throw new Error(
    `Role conflict detected during preflight (aborting before creating any users):\n - ${conflicts.join('\n - ')}`
  );
}

// 3. Execute idempotent creation (existing matching users are left untouched)
for (const step of preflightPlan) {
  const { entry, action } = step;

  if (action === 'skip') {
    print(
      `[init] User '${entry.user}' on '${entry.db}' already exists with expected role (readWrite); skipping.`
    );
    continue;
  }

  const targetDb = db.getSiblingDB(entry.db);
  const password = process.env[entry.envVar].trim();

  targetDb.createUser({
    user: entry.user,
    pwd: password,
    roles: [{ role: 'readWrite', db: entry.db }],
  });

  print(`[init] Created user '${entry.user}' on '${entry.db}' (role: readWrite).`);
}

print('[init] Completed safe user initialization check for all 7 service databases.');
