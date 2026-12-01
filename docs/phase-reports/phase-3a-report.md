# Phase 3A Completion Report: Per-Service MongoDB Connections & Models

> **Phase Status:** `Verified (code review and user-run manual tests passed)`  
> **Date:** 2026-12-01  
> **Target Phase:** Phase 3A (Per-Service MongoDB Connections & Foundational Models)

---

## 1. Phase Objective

Connect each of the seven business services (`auth-service`, `request-service`, `resource-service`, `scheduler-service`, `job-service`, `notification-service`, `audit-service`) to its own logical MongoDB database using environment-supplied `MONGODB_URI`, enforce database-backed readiness (`/health/ready`) and process-only liveness (`/health/live`), and define one foundational Mongoose model per owning service while keeping `workers/execution-worker` stateless and preserving the existing MongoDB container and `labmesh_mongodb_data` volume.

---

## 2. Review Fixes & Verified Details

1. **Host Port `27018` vs. `27017` in `.env.example`:**
   - Because an existing host `mongod` process occupies port `27017` on this workstation, Compose publishes LabMesh's `rs0` MongoDB container on `127.0.0.1:27018` (`MONGO_HOST_PORT=27018` in root `.env`).
   - All six service `.env.example` files (`request`, `resource`, `scheduler`, `job`, `notification`, `audit`) default to `mongodb://127.0.0.1:27018/<db>?directConnection=true` with a comment explaining to use `27017` if `MONGO_HOST_PORT=27017`, or `mongodb:27017/<db>?replicaSet=rs0` inside Docker Compose.

2. **`Resource` Model `healthStatus` vs. Phase 0 Redis Ownership:**
   - Per [02-service-responsibilities.md](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-0/02-service-responsibilities.md), Resource Service owns static catalog records (`resource ID`, `resource name`, `capability tags`, `adminStatus` `enabled`/`disabled`, `metadata`), while dynamic resource health and heartbeat liveliness are stored temporarily in **Redis**.
   - Removed `healthStatus` (and the `{ adminStatus: 1, healthStatus: 1 }` compound index) from [resource.model.js](file:///c:/Users/monus/OneDrive/Desktop/labmesh/services/resource-service/src/models/resource.model.js), replacing the index with `{ adminStatus: 1 }`.
   - Flagged as an unresolved decision whether any durable `SUSPICIOUS` marker will be persisted in MongoDB in Phase 4/5.

3. **Auth User Model Registration on Startup:**
   - [services/auth-service/src/index.js](file:///c:/Users/monus/OneDrive/Desktop/labmesh/services/auth-service/src/index.js) now imports `./models/user.model.js` on startup (matching the other six services) without altering Auth Service's existing behavior.
   - Verified the module loads cleanly via `node -e "import('./services/auth-service/src/models/user.model.js')..."` (`Auth User model loaded: User collection: users`).

4. **Strict Integer Environment Validation:**
   - Updated `src/config/env.js` in all six new services to validate `PORT`, `MONGODB_CONNECT_TIMEOUT_MS`, `MONGODB_READINESS_TIMEOUT_MS`, and `MONGODB_RETRY_INTERVAL_MS` using `parseStrictPositiveInt()` (`/^\d+$/` check + safe integer range check), rejecting malformed values like `3001abc` or `5000ms` without exposing credentials.

5. **Formatting & README Corrections:**
   - Formatted [docs/PROJECT_PHASES.md](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/PROJECT_PHASES.md) with Prettier so `npm run format:check` exits `0`.
   - Updated [README.md](file:///c:/Users/monus/OneDrive/Desktop/labmesh/README.md) so Phase 2 is described in past tense and Phase 3A status remains `Phase 3A in progress`.

---

## 3. Files Changed for Phase 3A & Pre-Existing Phase 3B Files

- **Auth Service (`services/auth-service/`):**
  - [index.js](file:///c:/Users/monus/OneDrive/Desktop/labmesh/services/auth-service/src/index.js): Added `import './models/user.model.js';`.
  - [user.model.js](file:///c:/Users/monus/OneDrive/Desktop/labmesh/services/auth-service/src/models/user.model.js): Foundational `User` Mongoose model (`users` collection).
- **Six Business Services (`request-service`, `resource-service`, `scheduler-service`, `job-service`, `notification-service`, `audit-service`):**
  - `package.json` (`mongoose: ^8.12.2`), `.env.example` (`127.0.0.1:27018/<db>?directConnection=true`), `src/config/env.js` (strict integer validation + `sanitizeMongoUri()`), `src/db/connection.js`, `src/models/*.model.js`, `src/controllers/health.controller.js`, `src/routes/health.routes.js`, `src/app.js`, and `src/server.js`.
- **Root:**
  - [package-lock.json](file:///c:/Users/monus/OneDrive/Desktop/labmesh/package-lock.json), [README.md](file:///c:/Users/monus/OneDrive/Desktop/labmesh/README.md), [docs/PROJECT_PHASES.md](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/PROJECT_PHASES.md), and [docs/phase-reports/phase-3a-report.md](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-reports/phase-3a-report.md).
- **Execution Worker (`workers/execution-worker/`):** Untouched (stateless, no DB or model).
- **Pre-existing Phase 3B files left untouched & unstaged:**
  - [docs/phase-3/mongodb-ownership-and-migration.md](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-3/mongodb-ownership-and-migration.md)
  - [scripts/mongodb/init-databases-and-users.js](file:///c:/Users/monus/OneDrive/Desktop/labmesh/scripts/mongodb/init-databases-and-users.js)
  - Root [.env.example](file:///c:/Users/monus/OneDrive/Desktop/labmesh/.env.example) (`MONGO_*_PASSWORD` commented lines)
  - [.gitignore](file:///c:/Users/monus/OneDrive/Desktop/labmesh/.gitignore) (`infra/mongodb/keyfile`, `services/*/.env`, `workers/*/.env`)
  - [eslint.config.js](file:///c:/Users/monus/OneDrive/Desktop/labmesh/eslint.config.js) (`scripts/mongodb/**/*.js` globals)

---

## 4. Seven-Service Database & Model Table

| Service                | Database                | Env Var       | Model (`collection`)                    | Key Fields                                                                                                                                            | Indexes                                                                                                                                                 |
| :--------------------- | :---------------------- | :------------ | :-------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `auth-service`         | `labmesh_auth`          | `MONGODB_URI` | `User` (`users`)                        | `email`, `passwordHash` (`select: false`), `role` (`user`/`admin`), `timestamps`                                                                      | `{ email: 1 }` (unique), `{ role: 1 }`                                                                                                                  |
| `request-service`      | `labmesh_requests`      | `MONGODB_URI` | `ResourceRequest` (`resource_requests`) | `userId`, `requestType` (`RESERVATION`/`JOB`), `requiredCapabilities`, `requestedStart`, `requestedEnd`, `status`, `reservationId`, `rejectionReason` | `{ userId: 1, createdAt: -1 }`, `{ status: 1, requestedStart: 1 }`                                                                                      |
| `resource-service`     | `labmesh_resources`     | `MONGODB_URI` | `Resource` (`resources`)                | `name`, `capabilities`, `adminStatus` (`enabled`/`disabled`), `metadata`                                                                              | `{ name: 1 }` (unique), `{ adminStatus: 1 }`, `{ capabilities: 1 }`                                                                                     |
| `scheduler-service`    | `labmesh_scheduler`     | `MONGODB_URI` | `Reservation` (`reservations`)          | `requestId`, `resourceId`, `userId`, `startTime`, `endTime`, `status` (`CONFIRMED`/`ACTIVE`/`COMPLETED`/`CANCELLED`)                                  | `{ requestId: 1 }` (unique), `{ resourceId: 1, status: 1, startTime: 1, endTime: 1 }`, `{ userId: 1, startTime: -1 }`                                   |
| `job-service`          | `labmesh_jobs`          | `MONGODB_URI` | `Job` (`jobs`)                          | `userId`, `reservationId`, `jobType`, `parameters`, `retrySafe`, `status`, `attemptCount`, `currentAttemptId`                                         | `{ userId: 1, createdAt: -1 }`, `{ status: 1, updatedAt: -1 }`, `{ reservationId: 1 }`                                                                  |
| `notification-service` | `labmesh_notifications` | `MONGODB_URI` | `NotificationLog` (`notification_logs`) | `userId`, `eventId`, `eventType`, `channel` (`WEBSOCKET`), `payload`, `deliveryStatus`, `deliveredAt`                                                 | `{ eventId: 1, userId: 1 }` (unique), `{ userId: 1, createdAt: -1 }`, `{ deliveryStatus: 1 }`                                                           |
| `audit-service`        | `labmesh_audit`         | `MONGODB_URI` | `AuditLog` (`audit_logs`)               | `eventId`, `eventType`, `sourceService`, `actorId`, `entityType`, `entityId`, `occurredAt`, `payload`, `createdAt`                                    | `{ eventId: 1 }` (unique), `{ eventType: 1, occurredAt: -1 }`, `{ sourceService: 1, occurredAt: -1 }`, `{ entityType: 1, entityId: 1, occurredAt: -1 }` |

---

## 5. Liveness, Readiness, Retry, Outage Recovery, and Shutdown Behavior

- **Liveness (`GET /health/live`):** Returns HTTP `200` with `status: 'ok'`, `service`, `timestamp`, and `uptimeSeconds` without querying MongoDB.
- **Readiness (`GET /health/ready`):** Checks `mongoose.connection.readyState === 1` and races `mongoose.connection.db.admin().ping()` against `MONGODB_READINESS_TIMEOUT_MS` (default `2000ms`). Returns HTTP `200` (`database: 'connected'`) on success, or HTTP `503` (`database: 'disconnected'`) when disconnected or timed out.
- **Initial Retry:** On startup, the HTTP server binds immediately and invokes `connectDb()` asynchronously. If MongoDB is unavailable, `scheduleRetry()` schedules a single non-overlapping `setTimeout` (`.unref()`) at `MONGODB_RETRY_INTERVAL_MS` (default `5000ms`), repeating until connected or shutdown begins.
- **Outage Recovery:** Once connected, Mongoose's driver handles socket reconnection (`disconnected` -> readiness `503`; `reconnected` -> readiness `200`).
- **Graceful Shutdown:** On `SIGINT`/`SIGTERM`, `stopDbConnectionRetries()` sets `isShutdown = true` and clears any pending retry timer; `server.close()` stops new HTTP requests, `disconnectDb()` closes Mongoose (or aborts an in-flight connect on completion), with a `10000ms` `.unref()` forced-exit fallback.
- **Differences from Auth Service:** Auth Service uses `pino`/`pino-http` structured logging and centralized `notFoundHandler`/`errorHandler` middleware; the six new services use `console.*` logging with `sanitizeMongoUri()` masking and minimal Express apps consistent with their Phase 2 scaffolds.

---

## 6. Check Results & Exit Codes

### Checks Run

| Command                                                                                                  | Exit Code | Actual Output                                                                                                        |
| :------------------------------------------------------------------------------------------------------- | :-------- | :------------------------------------------------------------------------------------------------------------------- |
| `npm run format:check`                                                                                   | `0`       | `All matched files use Prettier code style!`                                                                         |
| `npm run lint`                                                                                           | `0`       | `eslint .` passed with 0 errors and 0 warnings.                                                                      |
| `Get-ChildItem -Path services -Filter *.js -Recurse \| ForEach-Object { node --check $_.FullName }`      | `0`       | `Syntax check passed for all service JS files`.                                                                      |
| `npm test`                                                                                               | `0`       | 25/25 tests passed (`@labmesh/auth-service`: 16 passed across 4 suites; `test/target-validation.test.js`: 9 passed). |
| Auth User model import check (`node -e "import('./services/auth-service/src/models/user.model.js')..."`) | `0`       | `Auth User model loaded: User collection: users`.                                                                    |
| Strict integer validation check (`node -e "import('./services/request-service/src/config/env.js')..."`)  | `0`       | Rejected `PORT="3001abc"` and `MONGODB_CONNECT_TIMEOUT_MS="5000ms"` with clear validation errors.                    |

### Manual & Docker Verification (User-Run, Passed)

- **Six host service health checks:** Passed against each service's logical MongoDB database.
- **Initial unavailable recovery:** Readiness returned `503` while MongoDB was unavailable and recovered to `200` (`database=connected`) in the same process once MongoDB became available.
- **Established connection outage recovery:** Transitioned `connected` -> `503` -> `connected` across a MongoDB outage and recovery cycle.
- **Phase 3A Docker images & smoke tests:** Seven Phase 3A images built and seven temporary containers returned `live=ok` and `ready=ok` with `database=connected`.

### Not Implemented / Not Verified in Phase 3A

- **Database authentication:** Least-privilege MongoDB users, replica-set keyfiles, and `--auth` enforcement belong to Phase 3B and are not yet enabled or verified.
- **Business CRUD behavior:** No registration, login, scheduling, or business CRUD endpoints exist or are verified.

---

## 7. Unresolved Decisions

- Whether `Resource` needs any durable suspicion flag in MongoDB in addition to Redis heartbeats and `ResourceSuspicious` events (Phase 4/5).
- Exact Kafka event schemas for `AuditLog` and `NotificationLog` payloads (Phase 6).
- Whether `Scheduler` uses a separate `ResourceAllocation` version collection alongside `Reservation` for multi-document locking (Phase 5/6).
- Exact `JobAttempt` collection vs. embedded attempts in `Job` (Phase 7).

---

## 8. Final `git status --short` and `git diff --stat`

```text
 M .env.example
 M .gitignore
 M README.md
 M docs/PROJECT_PHASES.md
 M eslint.config.js
 M package-lock.json
 M services/audit-service/.env.example
 M services/audit-service/package.json
 M services/audit-service/src/app.js
 M services/audit-service/src/controllers/health.controller.js
 M services/audit-service/src/routes/health.routes.js
 M services/audit-service/src/server.js
 M services/auth-service/src/index.js
 M services/job-service/.env.example
 M services/job-service/package.json
 M services/job-service/src/app.js
 M services/job-service/src/controllers/health.controller.js
 M services/job-service/src/routes/health.routes.js
 M services/job-service/src/server.js
 M services/notification-service/.env.example
 M services/notification-service/package.json
 M services/notification-service/src/app.js
 M services/notification-service/src/controllers/health.controller.js
 M services/notification-service/src/routes/health.routes.js
 M services/notification-service/src/server.js
 M services/request-service/.env.example
 M services/request-service/package.json
 M services/request-service/src/app.js
 M services/request-service/src/controllers/health.controller.js
 M services/request-service/src/routes/health.routes.js
 M services/request-service/src/server.js
 M services/resource-service/.env.example
 M services/resource-service/package.json
 M services/resource-service/src/app.js
 M services/resource-service/src/controllers/health.controller.js
 M services/resource-service/src/routes/health.routes.js
 M services/resource-service/src/server.js
 M services/scheduler-service/.env.example
 M services/scheduler-service/package.json
 M services/scheduler-service/src/app.js
 M services/scheduler-service/src/controllers/health.controller.js
 M services/scheduler-service/src/routes/health.routes.js
 M services/scheduler-service/src/server.js
?? docs/phase-3/
?? docs/phase-reports/phase-3a-report.md
?? scripts/mongodb/
?? services/audit-service/src/config/
?? services/audit-service/src/db/
?? services/audit-service/src/models/
?? services/auth-service/src/models/
?? services/job-service/src/config/
?? services/job-service/src/db/
?? services/job-service/src/models/
?? services/notification-service/src/config/
?? services/notification-service/src/db/
?? services/notification-service/src/models/
?? services/request-service/src/config/
?? services/request-service/src/db/
?? services/request-service/src/models/
?? services/resource-service/src/config/
?? services/resource-service/src/db/
?? services/resource-service/src/models/
?? services/scheduler-service/src/config/
?? services/scheduler-service/src/db/
?? services/scheduler-service/src/models/
```

```text
 .env.example                                       | 14 +++++
 .gitignore                                         |  5 ++
 README.md                                          | 11 ++--
 docs/PROJECT_PHASES.md                             | 22 ++++----
 eslint.config.js                                   |  9 ++++
 package-lock.json                                  | 18 ++++---
 services/audit-service/.env.example                |  6 ++-
 services/audit-service/package.json                |  3 +-
 services/audit-service/src/app.js                  | 19 ++++---
 .../src/controllers/health.controller.js           | 27 ++++++++--
 services/audit-service/src/routes/health.routes.js | 13 ++---
 services/audit-service/src/server.js               | 62 +++++++++++++++++-----
 services/auth-service/src/index.js                 |  1 +
 services/job-service/.env.example                  |  6 ++-
 services/job-service/package.json                  |  3 +-
 services/job-service/src/app.js                    | 19 ++++---
 .../src/controllers/health.controller.js           | 27 ++++++++--
 services/job-service/src/routes/health.routes.js   | 13 ++---
 services/job-service/src/server.js                 | 62 +++++++++++++++++-----
 services/notification-service/.env.example         |  6 ++-
 services/notification-service/package.json         |  3 +-
 services/notification-service/src/app.js           | 19 ++++---
 .../src/controllers/health.controller.js           | 27 ++++++++--
 .../src/routes/health.routes.js                    | 13 ++---
 services/notification-service/src/server.js        | 62 +++++++++++++++++-----
 services/request-service/.env.example              |  6 ++-
 services/request-service/package.json              |  3 +-
 services/request-service/src/app.js                | 19 ++++---
 .../src/controllers/health.controller.js           | 27 ++++++++--
 .../request-service/src/routes/health.routes.js    | 13 ++---
 services/request-service/src/server.js             | 62 +++++++++++++++++-----
 services/resource-service/.env.example             |  6 ++-
 services/resource-service/package.json             |  3 +-
 services/resource-service/src/app.js               | 19 ++++---
 .../src/controllers/health.controller.js           | 27 ++++++++--
 .../resource-service/src/routes/health.routes.js   | 13 ++---
 services/resource-service/src/server.js            | 62 +++++++++++++++++-----
 services/scheduler-service/.env.example            |  6 ++-
 services/scheduler-service/package.json            |  3 +-
 services/scheduler-service/src/app.js              | 19 ++++---
 .../src/controllers/health.controller.js           | 27 ++++++++--
 .../scheduler-service/src/routes/health.routes.js  | 13 ++---
 services/scheduler-service/src/server.js           | 62 +++++++++++++++++-----
 43 files changed, 666 insertions(+), 194 deletions(-)
```

---

## 9. Confirmation

- `compose.yaml` was **not** modified.
- The existing MongoDB container and `labmesh_mongodb_data` volume were **not** modified, stopped, restarted, or reset.
- No database users were created, authentication was **not** enabled, no credentials/secrets were committed, and nothing was committed or pushed to GitHub.
