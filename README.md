# LabMesh

LabMesh is a distributed resource orchestration and job scheduling platform designed to coordinate shared resources, schedule reservations, execute asynchronous workloads, and recover gracefully from worker and resource failures.

---

## Current Status: Phase 3A Verified (Per-Service MongoDB Connections & Models)

This repository contains the Phase 1 foundation, Phase 2 service/worker scaffolds, and verified Phase 3A per-service MongoDB connections, DB-backed readiness checks, and foundational Mongoose models. Phase 3B (least-privilege database users and authentication migration), gateway, Redis, Kafka, RabbitMQ, and full Compose integration belong to later phases.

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
- **Phase 3A Verification:** Six host service health checks passed; initial unavailable readiness returned `503` and recovered in the same process; an established connection transitioned `connected` -> `503` -> `connected`; and seven Phase 3A Docker images built with temporary containers returning `live=ok` and `ready=ok` (`database=connected`). Database authentication and CRUD behavior are not yet implemented or verified.

### Not Implemented Yet

- **No Business Logic:** No user registration, credential storage, password hashing, token generation (JWT), or role-based access control.
- **No Microservice APIs:** No request intake, resource inventory, scheduling algorithms, job execution, worker tasks, notifications, or audit streaming.
- **No Production Infrastructure:** No MongoDB authentication, TLS encryption, multi-node replica set, or cloud deployment.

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

> [!NOTE]
> If host port `27017` is already in use by a local MongoDB instance on your machine, edit `.env` and set `MONGO_HOST_PORT=27018`. Inside the Docker network, service-to-service communication always uses `mongodb:27017`.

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
docker compose up -d --build
```

Verify container states:

```powershell
docker compose ps
```

### 5. Verify Health Endpoints

- **Liveness:**

  ```powershell
  Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/live"
  ```

  _Expected:_ HTTP `200 OK`, JSON body:

  ```json
  { "status": "ok", "service": "auth-service", "timestamp": "...", "uptimeSeconds": 14 }
  ```

- **Readiness:**
  ```powershell
  Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/ready"
  ```
  _Expected:_ HTTP `200 OK`, JSON body:
  ```json
  { "status": "ok", "service": "auth-service", "database": "connected", "timestamp": "..." }
  ```

### 6. Run the MongoDB Multi-Document Transaction Integration Check

Verify that the local single-node replica set supports ACID multi-document transactions in a dedicated test database (`labmesh_tx_verify`):

```powershell
npm run test:transactions
```

_Expected output:_

```text
[tx-verify] Target Host: 127.0.0.1:27018
[tx-verify] Target Database: labmesh_tx_verify
[tx-verify] Connected to MongoDB.
[tx-verify] Confirmed replica set membership: rs0
[tx-verify] Running Test 1: Commit Multi-Document Transaction...
[tx-verify] PASS: Multi-document transaction commit verified successfully (2 documents persisted).
[tx-verify] Running Test 2: Abort / Rollback Multi-Document Transaction...
[tx-verify] PASS: Multi-document transaction rollback verified successfully (0 documents persisted).
[tx-verify] SUCCESS: All multi-document transaction checks passed.
[tx-verify] Cleaning up run-specific test documents...
[tx-verify] Cleanup completed (2 documents deleted). Database and collections preserved.
```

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
- **Port Binding:** Database ports are explicitly bound to `127.0.0.1` (`localhost`) to prevent exposing the unauthenticated database to local network interfaces.
- **Credential Segmentation:** Database authentication is not implemented in this phase. Production-grade access controls and authentication will be introduced in subsequent hardening phases.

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
