# LabMesh

LabMesh is a distributed, resource-agnostic foundation for orchestrating shared resources and scheduling jobs. It can represent GPUs, 3D printers, IoT kits, servers, workstations, Raspberry Pi boards, robotics, and lab equipment. The architecture and infrastructure are verified; Auth, Resource, Request, Scheduler reservation, and Job lifecycle endpoints are implemented, while other business workflows remain planned.

## Architecture

```mermaid
flowchart LR
  C[Clients] --> G[NGINX API Gateway]
  G --> A[Auth]
  G --> R[Request]
  G --> I[Resource]
  G --> S[Scheduler]
  G --> J[Job]
  G --> N[Notification]
  G --> U[Audit]
  A --> M[(MongoDB: 7 isolated DBs)]
  R --> M
  I --> M
  S --> M
  J --> M
  N --> M
  U --> M
  J -. future tasks .-> Q[RabbitMQ]
  Q -. future delivery .-> W[Execution Worker]
  J -. future events .-> K[Kafka KRaft]
  S -. future locks .-> D[Redis]
```

All 16 Compose services share the dedicated `labmesh_network` bridge. Dotted links are planned integrations; there are no Redis, Kafka, or RabbitMQ clients in application code.

## Services and API routes

All seven business services have independent config, health routes, MongoDB connection code, and a foundational Mongoose model. The gateway strips the listed prefix before proxying and redirects a bare prefix to its trailing-slash form with HTTP `308`. Each account has `readWrite` access only to its own database. Services must not query another service's collections or use cross-service Mongoose `populate`; cross-service IDs remain opaque.

| Service      | Internal port | Gateway prefix           | MongoDB database        | App user                    | Foundational model          |
| ------------ | ------------: | ------------------------ | ----------------------- | --------------------------- | --------------------------- |
| Auth         |          3000 | `/api/v1/auth/`          | `labmesh_auth`          | `labmesh_auth_user`         | `user.model.js`             |
| Request      |          3001 | `/api/v1/requests/`      | `labmesh_requests`      | `labmesh_request_user`      | `resource-request.model.js` |
| Resource     |          3002 | `/api/v1/resources/`     | `labmesh_resources`     | `labmesh_resource_user`     | `resource.model.js`         |
| Scheduler    |          3003 | `/api/v1/scheduling/`    | `labmesh_scheduler`     | `labmesh_scheduler_user`    | `reservation.model.js`      |
| Job          |          3004 | `/api/v1/jobs/`          | `labmesh_jobs`          | `labmesh_job_user`          | `job.model.js`              |
| Notification |          3005 | `/api/v1/notifications/` | `labmesh_notifications` | `labmesh_notification_user` | `notification-log.model.js` |
| Audit        |          3006 | `/api/v1/audit/`         | `labmesh_audit`         | `labmesh_audit_user`        | `audit-log.model.js`        |

These are the repository's canonical database names; they correspond to the original architecture brief's seven `labmesh_*_db` logical databases. MongoDB collections are created lazily. The separate, stateless `execution-worker` listens on internal port `3100`; it has no MongoDB credentials and is not an eighth business service.

## Gateway

The gateway uses pinned `nginx:1.27.5-alpine` with modular `conf.d/` and `includes/` files. Seven `upstream ... resolve` blocks use Docker DNS (`127.0.0.11 valid=10s`). It forwards or generates `X-Request-ID`, limits API traffic to `10r/s` with `burst=20` while exempting `/health`, supports WebSocket upgrade on `/api/v1/notifications/`, and returns distinct JSON `502`, `503`, and `504` errors. TLS termination is a future deployment step. NGINX Open Source uses passive failure detection here, and DNS updates can lag by up to the configured 10-second refresh period. See [gateway details](api-gateway/README.md).

## Infrastructure

The root `compose.yaml` defines four infrastructure servers, three one-shot initializers, one gateway, seven services, and one worker. The gateway is the only published application entry point. Service and worker ports remain internal; infrastructure inspection ports bind to host loopback. Four active named volumes are pinned and must be preserved.

| Component | Pinned image                       | Internal endpoint                    | Host loopback default                                                 | Persistent volume       |
| --------- | ---------------------------------- | ------------------------------------ | --------------------------------------------------------------------- | ----------------------- |
| MongoDB   | `mongo:7.0.14`                     | `mongodb:27017`                      | `${MONGO_HOST_PORT:-27017}`                                           | `labmesh_mongodb_data`  |
| Redis     | `redis:7.4.2-alpine`               | `redis:6379`                         | `${REDIS_HOST_PORT:-6379}`                                            | `labmesh_redis_data`    |
| Kafka     | `apache/kafka:3.9.2`               | `kafka:9092`                         | `${KAFKA_HOST_PORT:-9094}`                                            | `labmesh_kafka_data`    |
| RabbitMQ  | `rabbitmq:4.0.9-management-alpine` | `rabbitmq:5672`; UI `rabbitmq:15672` | `${RABBITMQ_HOST_PORT:-5672}`; UI `${RABBITMQ_MGMT_HOST_PORT:-15672}` | `labmesh_rabbitmq_data` |

- **MongoDB:** A single-node `rs0` replica set uses keyfile authentication and seven database-scoped users. Official MongoDB Docker init scripts run only when `/data/db` is empty, never on an ordinary restart. `mongodb-init` instead runs `scripts/mongodb/bootstrap-authenticated-replica.js`, which checks the replica set and loads the idempotent `init-databases-and-users.js`. On an existing prepared volume, verify without writes using `node scripts/mongodb/verify-auth.mjs` (nine isolation checks). Never run `docker compose down -v`.
- **Redis:** AOF persistence (`appendonly yes`, `appendfsync everysec`), `maxmemory 256mb`, and `maxmemory-policy noeviction` protect future lock keys from eviction. Startup requires `REDIS_PASSWORD`; the verified startup command accommodates the existing AOF directory ownership. No application Redis operations exist. See [Redis details](infra/redis/README.md).
- **Kafka:** One KRaft broker (no ZooKeeper) disables automatic topic creation. `kafka-init` provisions `request-events`, `resource-events`, `job-events`, and `user-events`, each with three partitions and replication factor one. The internal listener is `kafka:9092`; the loopback host listener is `127.0.0.1:9094`. No producers or consumers exist. See [Kafka details](infra/kafka/README.md).
- **RabbitMQ:** `hostname: rabbitmq` preserves the Erlang node identity. A non-guest user is seeded from local configuration; `rabbitmq-init` imports secret-free topology from `definitions.json`. Durable direct exchanges route to `execute-job-queue`, `retry-job-queue`, `cancel-job-queue`, and `dead-letter-queue`. No application publishers or consumers exist. See [RabbitMQ details](infra/rabbitmq/README.md).

## Repository layout

```text
labmesh/
  compose.yaml                 authenticated 16-service stack
  .env.example                 local configuration template
  api-gateway/                 NGINX config, routes, Dockerfile, README
  services/                    seven independent business service workspaces
  workers/execution-worker/    separate stateless worker shell
  infra/mongodb/               protected keyfile location
  infra/redis/                 Redis config and README
  infra/kafka/                 topic initializer and README
  infra/rabbitmq/              broker config, topology initializer, README
  scripts/mongodb/             replica/user bootstrap and auth verifier
  test/                        repository tests
  .github/                     CI workflow
```

## Quick start

Install Node.js 24, npm, and Docker Compose. For a **fresh** stack, copy `.env.example` and replace every `CHANGE_ME` with unique secrets. Keep `.env` local; it and `infra/mongodb/keyfile` are Git-ignored.

```powershell
npm install
Copy-Item .env.example .env
```

Before the first MongoDB start, generate a keyfile and place it in the **fresh** `labmesh_mongodb_data` volume with ownership `999:999` and mode `0400`:

```powershell
$bytes = New-Object byte[] 756
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
[IO.File]::WriteAllText('infra/mongodb/keyfile', [Convert]::ToBase64String($bytes), [Text.Encoding]::ASCII)
docker volume create labmesh_mongodb_data
docker create --name labmesh-keyfile-seed --mount type=volume,source=labmesh_mongodb_data,target=/data/db --entrypoint sleep mongo:7.0.14 300
docker start labmesh-keyfile-seed
docker cp infra/mongodb/keyfile labmesh-keyfile-seed:/data/db/keyfile
docker exec labmesh-keyfile-seed chown 999:999 /data/db/keyfile
docker exec labmesh-keyfile-seed chmod 400 /data/db/keyfile
docker rm -f labmesh-keyfile-seed
docker compose up -d
```

For an **existing prepared** stack, retain its `.env`, keyfile, and all named volumes; simply run `docker compose up -d`. Do not regenerate credentials or reset data. On Windows, set `MONGO_HOST_PORT`, `RABBITMQ_HOST_PORT`, or `RABBITMQ_MGMT_HOST_PORT` in ignored local `.env` when standard host ports cannot bind. This host uses RabbitMQ loopback ports `5673` and `15673` while container ports remain `5672` and `15672`. The worker alone can be scaled with `docker compose up -d --no-deps --scale execution-worker=2 execution-worker`.

## Validation

```powershell
docker compose config --quiet
docker compose ps -a
docker compose exec -T api-gateway nginx -t
curl.exe -i http://127.0.0.1:8080/health
$routes = 'auth','requests','resources','scheduling','jobs','notifications','audit'
foreach ($route in $routes) {
  curl.exe -i "http://127.0.0.1:8080/api/v1/$route/health/live"
  curl.exe -i "http://127.0.0.1:8080/api/v1/$route/health/ready"
}
node scripts/mongodb/verify-auth.mjs
docker compose exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli ping'
docker compose exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --list
docker compose exec -T rabbitmq rabbitmqctl list_queues name durable
npm.cmd test
npm.cmd run lint
npm.cmd run format:check
```

## Current status

### Jobs and execution worker

The Job Service exposes authenticated `POST /jobs`, `GET /jobs`, `GET /jobs/:id`, `PATCH /jobs/:id`, and `DELETE /jobs/:id` under `/api/v1/jobs/`. Users submit jobs and see their own records; admins manage lifecycle transitions and retries. Running increments the attempt count and sets an attempt ID. Failed or uncertain jobs can be requeued only when marked `retrySafe`. The internal Execution Worker exposes `POST /run` on port `3100` for bounded task simulation, returning `SUCCEEDED` or `FAILED`. Automatic queue delivery and broker integration remain future work.

### Scheduler reservations

The Scheduler Service exposes `POST /reservations`, `GET /reservations`, `GET /reservations/:id`, `PATCH /reservations/:id`, and `DELETE /reservations/:id` under `/api/v1/scheduling/`. Admins create and manage reservations; users can list and read their own reservations and cancel a nonterminal one. Confirmed and active reservations block overlapping time slots for the same resource. Admins can activate a confirmed reservation, complete an active reservation, or cancel one; terminal reservations cannot be changed. This slice schedules explicit reservations without an automatic matching algorithm.

### Resource requests

The Request Service exposes authenticated `POST /`, `GET /`, `GET /:id`, `PATCH /:id`, and `DELETE /:id` under `/api/v1/requests/`. New reservation or job requests start as `SUBMITTED`, with their owner taken from the Auth JWT. Users see and edit only their own requests; admins can list and review all requests. Owners can edit a submitted request or cancel a nonterminal request. Admins can change status, but rejection requires a reason. Scheduled, rejected, and cancelled requests cannot be modified; owners may delete submitted or cancelled requests, while admins may delete any request. Scheduling and job execution remain future work.

### Resource registry

The Resource Service exposes authenticated `GET /` and `GET /:id` plus admin-only `POST /`, `PATCH /:id`, and `DELETE /:id` under the gateway prefix `/api/v1/resources/`. Resource records have a name, capabilities, an enabled or disabled admin status, and metadata. The service verifies Auth Service JWTs using the shared local `JWT_SECRET`; it stores resources only in `labmesh_resources`.

### Auth signup, login, and administration

The Auth Service now exposes `POST /signup` (public accounts always receive `user`), `POST /login` (one endpoint for users and admins), authenticated `GET /me`, and admin-only `GET /admin/users` and `PATCH /admin/users/:id/role`. Through the gateway these appear under `/api/v1/auth/`. Passwords use scrypt hashes; short-lived HS256 access tokens use `JWT_SECRET` from ignored local `.env`. To bootstrap the first admin, set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` only for a targeted run of `node services/auth-service/src/scripts/seed-admin.js`; the script is idempotent and never opens public admin signup. Redis, Kafka, and RabbitMQ client integrations remain future work.

**Implemented and verified:** the seven independent service shells and isolated MongoDB connections, authenticated replica set, NGINX routing and health checks, persistent Redis/Kafka/RabbitMQ foundations, and the stateless worker shell. The full Compose stack has 13 healthy long-running containers and three successful one-shot initializers.

**Planned:** scheduling algorithms, automatic job dispatch and retry execution, broker client code, worker heartbeats/recovery, frontend, and AI. Health endpoints and foundational models do not imply those business workflows are implemented.
