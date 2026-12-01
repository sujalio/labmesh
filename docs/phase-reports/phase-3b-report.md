# Phase 3B Completion Report: MongoDB Authentication and Bootstrap

> **Status:** Verified locally; ready for review
> **Date:** 2026-12-02

## Scope

Enable MongoDB replica-set access control without resetting `labmesh_mongodb_data`, give each of the seven business services a user limited to its own logical database, and verify that a separate fresh volume can initialize safely. The execution worker has no MongoDB account.

## Files

- `compose.auth.yaml` adds the replica-set keyfile, authenticated health check, authenticated Auth Service connection, and idempotent `mongodb-init` bootstrap while retaining the existing Compose volume and ports.
- `scripts/mongodb/bootstrap-authenticated-replica.js` authenticates as admin, initiates `rs0` only if uninitialized, waits for primary election, and invokes `init-databases-and-users.js`.
- `scripts/mongodb/init-databases-and-users.js` validates passwords, preflights role conflicts, and creates or skips the seven database users.
- `scripts/mongodb/verify-auth.mjs` checks the admin role, unauthenticated denial, and each service user's own-database access and cross-database denial.
- `scripts/mongodb/verify-fresh-compose.ps1` tests an isolated fresh Compose volume with disposable credentials, keyfile, port, and project; it cleans up after success.
- Root and service `.env.example` files show scoped authenticated URIs without real credentials. `README.md` and `docs/phase-3/mongodb-ownership-and-migration.md` record the startup and migration procedures.

## Verification

| Check                             | Result                                                                                                                                         |
| :-------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| Pre-auth archive and SHA-256 copy | User verified the backup before migration; `mongorestore --dryRun` exited `0`. This was not a full restore rehearsal.                          |
| Existing-volume cutover           | Authenticated MongoDB became healthy, Auth Service readiness reported `database=connected`, and all seven service passwords authenticated.     |
| Live bootstrap rerun              | `rs0` was already initialized, all seven users were skipped with expected `readWrite` roles, exit code `0`.                                    |
| Live access isolation             | Anonymous listing denied, admin had root role, and each service user could list only its own database.                                         |
| Disposable fresh-volume Compose   | `rs0` initiated, seven service users created, nine access checks passed, and the project containers, network, and labeled volume were removed. |
| Local checks                      | `npm run lint`, `npm run format:check`, `npm test` (25 passing tests), and combined Compose configuration validation passed.                   |

## Operational Boundaries

- The existing `labmesh_mongodb_data` volume and its stored keyfile remain in use. Do not run `docker compose down -v`. Start the authenticated stack with `docker compose -f compose.yaml -f compose.auth.yaml up -d`.
- A new volume needs a readable keyfile in `/data/db/keyfile` and non-placeholder admin and service passwords in `.env` before Compose starts. Real credentials and the keyfile are ignored by Git.
- These checks validate connectivity and authorization boundaries. They do not verify business CRUD, transaction behavior after authentication, TLS, or a multi-node deployment.
- Changes remain in the working tree for review; nothing was committed or pushed.
