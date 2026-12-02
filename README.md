# LabMesh

LabMesh is a distributed resource orchestration and job scheduling platform designed to coordinate shared resources, schedule reservations, execute asynchronous workloads, and recover gracefully from worker and resource failures.

---

## Current Status: Phase 8 Full Compose Integration (Live Verified)

This repository contains the Phase 1 foundation, Phase 2 service/worker scaffolds, verified Phase 3A/3B MongoDB ownership and authentication, the live-verified Phase 4 NGINX API Gateway, and the Phase 5 Redis, Phase 6 Kafka, and Phase 7 RabbitMQ infrastructure foundations. Redis, Kafka, and RabbitMQ are not yet used by application services or workers. Phase 8 integrates all seven services and the worker in root Compose. The root `compose.yaml` starts the authenticated stack with `docker compose up -d`.

### What is Implemented in Phase 1

- **Monorepo Structure:** npm workspaces layout housing services and documentation.
- **Auth Service Shell:** Minimal Express.js microservice shell with clean architectural separation between configuration, routing, health controllers, database connectivity, request logging, and centralized error handling.
- **Health Probes & Initial Connection Recovery:**
  - `GET /health/live`: Unconditional liveness probe indicating process health (does not query database).
  - `GET /health/ready`: Bounded database readiness probe indicating MongoDB replica-set availability.
  - Controlled, bounded retry loop (`MONGODB_RETRY_INTERVAL_MS=5000`) for initially unavailable database connections with graceful shutdown cancellation.
- **Local MongoDB Replica Set:** Single-node MongoDB 7.0 replica set (`rs0`) in Docker Compose supporting ACID multi-document transactions with persistent data on a named volume.
- **Automated Verification:** Unit tests (16 tests across 4 suites), HTTP integration tests, code linting (ESLint 9), formatting checks (Prettier 3), and an isolated multi-document transaction commit/rollback verification script targeting dedicated database `labmesh_tx_verify`.
- **CI Workflow:** GitHub Actions configuration running linting, formatting, and unit tests on Node.js 24 LTS.

### What is Implemented in Phase 2

- **Independent service shells:** Request, Resource, Scheduler, Job, Notification, and Audit Services each have a minimal Express workspace, controller/router health structure, startup file, Dockerfile, and `.env.example`.
- **Worker scaffold:** A separate `workers/execution-worker` workspace with startup, health endpoints, Dockerfile, and `.env.example`. It does not consume messages or execute jobs.
- **Workspace layout:** npm workspaces now include both `services/*` and `workers/*`.

In Phase 2, those service readiness endpoints only confirmed the process shell was up; in Phase 3A, each of the seven business services connects to its own logical MongoDB database and bases `/health/ready` on that connection.

### What is Implemented in Phase 3A

- **Per-Service Database Ownership:** Each of the seven business services (`auth`, `request`, `resource`, `scheduler`, `job`, `notification`, `audit`) has its own logical MongoDB database, environment-based `MONGODB_URI`, bounded connection/retry/shutdown handling, DB-backed `/health/ready`, and one foundational Mongoose model.
- **Worker Isolation:** `workers/execution-worker` remains database-free with no Mongoose dependency or model.
- **Phase 3A Verification:** Six host service health checks passed; initial unavailable readiness returned `503` and recovered in the same process; an established connection transitioned `connected` -> `503` -> `connected`; and seven Phase 3A Docker images built with temporary containers returning `live=ok` and `ready=ok` (`database=connected`). Business CRUD behavior is not implemented or verified.

### What Is Verified in Phase 3B

- **MongoDB Access Control:** An authenticated Compose overlay uses the existing replica set, a keyfile stored in the existing persistent volume, a root admin, and seven separate `readWrite` users scoped to their own logical databases. The Auth Service connects as `labmesh_auth_user`.
- **Access Verification:** `node scripts/mongodb/verify-auth.mjs` confirmed the admin role, unauthenticated access denial, and own-database access with cross-database denial for all seven service users. See `docs/phase-3/mongodb-ownership-and-migration.md` for the migration checkpoints and rollback command.
- **Fresh Installation:** `scripts/mongodb/verify-fresh-compose.ps1` initialized a separate fresh-volume replica set, created the seven service users, verified access isolation, and cleaned up the disposable resources. A new installation still requires passwords in `.env` and a readable keyfile in the target MongoDB volume before starting Compose.

### What Is Verified in Phase 4

- **Gateway configuration:** Uses exact NGINX `1.27.5-alpine`, seven `/api/v1/*` routes, dynamic Docker DNS upstreams, shared proxy headers, correlation IDs, JSON errors, and rate limiting. Auth Service is exposed only inside the Compose network; NGINX is the only published application entry point.
- **Verification:** Compose validation, NGINX image build and syntax, loopback port policy, all required route and error probes, request IDs, and rate limiting passed live checks. Docker logged expected DNS lookup failures for services absent from the current Compose stack; the gateway stayed healthy and returned JSON 502 responses. See [api-gateway/README.md](file:///c:/Users/monus/OneDrive/Desktop/labmesh/api-gateway/README.md) and [phase-4-report.md](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-reports/phase-4-report.md).

### What Is Implemented in Phase 5

- **Redis Foundation:** Pinned `redis:7.4.2-alpine` configuration in root `compose.yaml`, protected by a local `REDIS_PASSWORD`, bound to `127.0.0.1`, with AOF persistence on the named `redis_data` volume, a 256 MB `noeviction` memory policy, and an authenticated health check.
- **No Application Integration:** No service, worker, or gateway connects to Redis or performs Redis operations. Planned key namespaces and persistence/security rationale are documented in [infra/redis/README.md](infra/redis/README.md).
- **Verification:** See [phase-5-report.md](docs/phase-reports/phase-5-report.md) for live status, auth, persistence, network, non-regression, and repository checks.

### What Is Implemented in Phase 6

- **Kafka Foundation:** Pinned `apache/kafka:3.9.2` single-node KRaft broker, loopback-only host listener, internal `kafka:9092` listener, and persistent `kafka_data` volume. Version 3.9.2 includes the upstream fix for [KAFKA-18281](https://issues.apache.org/jira/browse/KAFKA-18281); the listener binds use wildcard syntax.
- **Explicit Topic Governance:** An idempotent initializer creates only `request-events`, `resource-events`, `job-events`, and `user-events`, each with three partitions and replication factor one. Automatic topic creation is disabled.
- **No Application Integration:** No producer, consumer, event schema, or event-processing logic is implemented. The planned topic roles and safe verification commands are documented in [infra/kafka/README.md](infra/kafka/README.md).
- **Verification Status:** The broker is healthy, the KRaft quorum has leader 1, and `kafka-init` created exactly four three-partition topics with replication factor one. See [phase-6-report.md](docs/phase-reports/phase-6-report.md) for all live checks.

### What Is Implemented in Phase 7

- **RabbitMQ Foundation:** Pinned `rabbitmq:4.0.9-management-alpine` broker, non-guest local credentials, persistent `rabbitmq_data` volume, stable `rabbit@rabbitmq` node name, health check, and loopback-only AMQP and Management host ports.
- **Topology:** An idempotent initializer imports two durable direct exchanges, four durable classic queues, four bindings, and dead-letter routing. No producers, consumers, retry handlers, or job execution logic exist. See [infra/rabbitmq/README.md](infra/rabbitmq/README.md).
- **Verification:** Live broker, topology, user isolation, persistence, internal reachability, and non-regression checks are recorded in [phase-7-report.md](docs/phase-reports/phase-7-report.md). This Windows host denies the default `5672` and `15672` binds, so ignored local `.env` maps to loopback `5673` and `15673`; container ports remain `5672` and `15672`.

### What Is Implemented in Phase 8

- **Single authenticated stack:** Root `compose.yaml` defines all 16 services and one dedicated `labmesh_network` bridge network. All four active data volumes retain their existing explicit names.
- **Service isolation:** The seven business services have internal ports and only their own authenticated MongoDB URI; the worker has no MongoDB credentials. The gateway remains the sole published application entry point.
- **Live verification:** Thirteen long-running containers are healthy, three initializers exited successfully, all seven database readiness routes return `connected`, and the worker scaled to two replicas and back to one. See [phase-8-report.md](docs/phase-reports/phase-8-report.md).

### Not Implemented Yet

- **No Business Logic:** No user registration, credential storage, password hashing, token generation (JWT), or role-based access control.
- **No Microservice APIs:** No request intake, resource inventory, scheduling algorithms, job execution, worker tasks, notifications, or audit streaming.
- **No Production Infrastructure:** The local MongoDB stack has access control but no TLS encryption, multi-node replica set, or cloud deployment.

---

## Prerequisites & Verified Versions

The following software versions have been verified for local development:

| Component          | Minimum / Target Version | Verified Local Version |
| :----------------- | :----------------------- | :--------------------- |
| **Node.js**        | 24.x LTS                 | `v24.14.0`             |
| **npm**            | 10.x+                    | `11.6.0`               |
| **Docker Engine**  | 20.10+                   | `29.9.3`               |
| **Docker Compose** | v2.20+                   | `v5.7.0`               |
| **MongoDB Image**  | 7.0.x                    | `mongo:7.0.14`         |

---

## Local Development & PowerShell Quickstart

### 1. Configure Local Environment

Copy the environment template to create your local `.env` file (which is ignored by Git):

```powershell
Copy-Item .env.example .env
```

Set a unique admin password, seven unique service passwords, and unique Redis and RabbitMQ passwords in `.env` before starting the authenticated stack. Use a non-guest RabbitMQ username. Replace the example Auth Service URI password for host execution, and prepare the MongoDB keyfile as described in `docs/phase-3/mongodb-ownership-and-migration.md`. If you have an existing `.env` and volume, keep them; do not overwrite either one with the examples.

> [!NOTE]
> If host port `27017` is already in use by a local MongoDB instance on your machine, edit `.env` and set `MONGO_HOST_PORT=27018`. Inside the Docker network, service-to-service communication always uses `mongodb:27017`.

> Redis has its own loopback host port (`REDIS_HOST_PORT=6379`) and password (`REDIS_PASSWORD`) in `.env`; do not reuse a MongoDB password.

### 2. Install Project Dependencies

```powershell
npm install
```

### 3. Run Automated Checks

```powershell
# Run code linting
npm run lint

# Verify code formatting
npm run format:check

# Run application unit and HTTP tests
npm test
```

### 4. Start the Local Docker Compose Stack

```powershell
docker compose up -d
```

Verify container states:

```powershell
docker compose ps
```

### 5. Verify Health Endpoints

- **Gateway Health:**

  ```powershell
  Invoke-RestMethod -Uri "http://127.0.0.1:8080/health"
  ```

  The gateway binds to loopback by default. Set `API_GATEWAY_BIND_HOST=0.0.0.0` in `.env` only when non-loopback access is explicitly desired.

- **Auth Readiness via Gateway:**

  ```powershell
  Invoke-RestMethod -Uri "http://127.0.0.1:8080/api/v1/auth/health/ready"
  ```

- **Auth Liveness via Gateway:**

  ```powershell
  Invoke-RestMethod -Uri "http://127.0.0.1:8080/api/v1/auth/health/live"
  ```

  _Expected:_ HTTP `200 OK`, JSON body:

  ```json
  { "status": "ok", "service": "auth-service", "timestamp": "...", "uptimeSeconds": 14 }
  ```

### 6. Verify Authenticated MongoDB Access

Check that anonymous access is denied, the admin user has its root role, and each service user can access only its owning database:

```powershell
node scripts/mongodb/verify-auth.mjs
```

Expected: nine `[verify-auth] PASS` lines. The earlier `npm run test:transactions` utility targets an unauthenticated test database and does not run against this authenticated stack without separate test credentials.

### 7. Stop the Stack (Preserving Data)

To stop the containers without destroying your database volume:

```powershell
docker compose stop
```

or

```powershell
docker compose down
```

> [!CAUTION]
> Running `docker compose down -v` permanently destroys the `labmesh_mongodb_data` volume and all persisted data. Do not use the `-v` flag unless you intend a complete data reset.

---

## Local Replica Set Architecture & Security Limitations

- **Single-Stage Container Build:** The Auth Service Dockerfile is a single-stage container build utilizing `node:24-alpine` as runner; it is not multi-stage.
- **Development Only:** The MongoDB instance runs as a single-node replica set (`rs0`) solely to provide multi-document transaction semantics required by the LabMesh scheduling architecture. It does **not** provide high availability, automated failover, or physical redundancy.
- **Port Binding:** Database ports are explicitly bound to `127.0.0.1` (`localhost`); the authenticated overlay remains local development infrastructure.
- **Credential Segmentation:** The authenticated overlay uses per-service MongoDB users, with credentials in ignored local `.env`. The base Compose file alone still starts MongoDB without access control; use both Compose files for this migrated volume.

---

## Documentation Links

- **Phase 0 Specifications:**
  - [Project Scope & Boundaries](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-0/01-project-scope.md)
  - [Service Responsibilities](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-0/02-service-responsibilities.md)
  - [Workflows & State Models](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-0/03-workflows-and-state-models.md)
  - [Architecture Decision Records (ADRs)](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-0/04-architecture-decisions.md)
- **Phase 1 Manual Testing Guide:**
  - [Phase 1 Manual Testing Guide](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-1/manual-testing.md)
- **Phase Reports:**
  - [Phase 0 Report](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-reports/phase-0-report.md)
  - [Phase 1 Report](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-reports/phase-1-report.md)
  - [Phase 3A Report](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-reports/phase-3a-report.md)
  - [Phase 3B Report](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-reports/phase-3b-report.md)
  - [Phase 4 Report](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-reports/phase-4-report.md)
