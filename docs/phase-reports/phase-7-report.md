# Phase 7 RabbitMQ Foundation — Live Verification Report

**Verdict: ACCEPTED (PASS).** All broker, authentication, topology, idempotency, persistence, reachability, and non-regression checks passed. Windows denied local binds on `127.0.0.1:5672` and `127.0.0.1:15672`, so ignored local `.env` maps the loopback host ports to `127.0.0.1:5673` and `127.0.0.1:15673`. Container ports remain `5672` and `15672`, and `.env.example` retains the standard defaults. The failed initial starts did not start the broker; the successful start used `--no-deps`.

## Exact configuration files

### compose.rabbitmq.yaml

```yaml
# Phase 7 RabbitMQ foundation overlay.
# Start with the authenticated LabMesh stack:
#   docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml -f compose.rabbitmq.yaml up -d

services:
  rabbitmq:
    image: rabbitmq:4.0.9-management-alpine
    hostname: rabbitmq
    environment:
      RABBITMQ_DEFAULT_USER: '${RABBITMQ_USER:?RABBITMQ_USER must be set}'
      RABBITMQ_DEFAULT_PASS: '${RABBITMQ_PASSWORD:?RABBITMQ_PASSWORD must be set}'
      RABBITMQ_DEFAULT_VHOST: '/'
    ports:
      - '127.0.0.1:${RABBITMQ_HOST_PORT:-5672}:5672'
      - '127.0.0.1:${RABBITMQ_MGMT_HOST_PORT:-15672}:15672'
    volumes:
      - ./infra/rabbitmq/rabbitmq.conf:/etc/rabbitmq/rabbitmq.conf:ro
      - rabbitmq_data:/var/lib/rabbitmq
    healthcheck:
      test: ['CMD-SHELL', 'rabbitmq-diagnostics -q check_port_connectivity']
      interval: 10s
      timeout: 5s
      retries: 12
      start_period: 20s
    restart: unless-stopped

  rabbitmq-init:
    image: rabbitmq:4.0.9-management-alpine
    depends_on:
      rabbitmq:
        condition: service_healthy
    environment:
      RABBITMQ_USER: '${RABBITMQ_USER:?RABBITMQ_USER must be set}'
      RABBITMQ_PASSWORD: '${RABBITMQ_PASSWORD:?RABBITMQ_PASSWORD must be set}'
    volumes:
      - ./infra/rabbitmq/definitions.json:/etc/rabbitmq/definitions.json:ro
      - ./infra/rabbitmq/init-topology.sh:/scripts/init-topology.sh:ro
    command: ['sh', '/scripts/init-topology.sh']
    restart: 'no'

volumes:
  rabbitmq_data:
```

### infra/rabbitmq/rabbitmq.conf

```text
listeners.tcp.default = 5672
management.tcp.port = 15672
loopback_users.guest = true
default_vhost = /
```

### infra/rabbitmq/definitions.json

```json
{
  "exchanges": [
    {
      "name": "labmesh.jobs.direct",
      "vhost": "/",
      "type": "direct",
      "durable": true,
      "auto_delete": false,
      "internal": false,
      "arguments": {}
    },
    {
      "name": "labmesh.jobs.dlx",
      "vhost": "/",
      "type": "direct",
      "durable": true,
      "auto_delete": false,
      "internal": false,
      "arguments": {}
    }
  ],
  "queues": [
    {
      "name": "execute-job-queue",
      "vhost": "/",
      "durable": true,
      "auto_delete": false,
      "type": "classic",
      "arguments": {
        "x-dead-letter-exchange": "labmesh.jobs.dlx",
        "x-dead-letter-routing-key": "job.dead"
      }
    },
    {
      "name": "retry-job-queue",
      "vhost": "/",
      "durable": true,
      "auto_delete": false,
      "type": "classic",
      "arguments": {
        "x-dead-letter-exchange": "labmesh.jobs.dlx",
        "x-dead-letter-routing-key": "job.dead"
      }
    },
    {
      "name": "cancel-job-queue",
      "vhost": "/",
      "durable": true,
      "auto_delete": false,
      "type": "classic",
      "arguments": {
        "x-dead-letter-exchange": "labmesh.jobs.dlx",
        "x-dead-letter-routing-key": "job.dead"
      }
    },
    {
      "name": "dead-letter-queue",
      "vhost": "/",
      "durable": true,
      "auto_delete": false,
      "type": "classic",
      "arguments": {}
    }
  ],
  "bindings": [
    {
      "source": "labmesh.jobs.direct",
      "vhost": "/",
      "destination": "execute-job-queue",
      "destination_type": "queue",
      "routing_key": "job.execute",
      "arguments": {}
    },
    {
      "source": "labmesh.jobs.direct",
      "vhost": "/",
      "destination": "retry-job-queue",
      "destination_type": "queue",
      "routing_key": "job.retry",
      "arguments": {}
    },
    {
      "source": "labmesh.jobs.direct",
      "vhost": "/",
      "destination": "cancel-job-queue",
      "destination_type": "queue",
      "routing_key": "job.cancel",
      "arguments": {}
    },
    {
      "source": "labmesh.jobs.dlx",
      "vhost": "/",
      "destination": "dead-letter-queue",
      "destination_type": "queue",
      "routing_key": "job.dead",
      "arguments": {}
    }
  ]
}
```

### infra/rabbitmq/init-topology.sh

```sh
#!/bin/sh
set -eu

: "${RABBITMQ_USER:?RABBITMQ_USER must be set}"
: "${RABBITMQ_PASSWORD:?RABBITMQ_PASSWORD must be set}"
if [ "$RABBITMQ_USER" = "guest" ]; then
  echo 'Guest user is forbidden' >&2
  exit 1
fi

rabbitmqadmin --host rabbitmq --port 15672 --username "$RABBITMQ_USER" --password "$RABBITMQ_PASSWORD" --non-interactive definitions import --file /etc/rabbitmq/definitions.json
rabbitmqadmin --host rabbitmq --port 15672 --username "$RABBITMQ_USER" --password "$RABBITMQ_PASSWORD" --non-interactive queues list --columns name
```

## Live checks

### 1. Combined Compose syntax

`docker compose [all six overlays] config --quiet`

```text

exit=0
```

### 2. Missing-credentials fail-fast (config only)

`COMPOSE_DISABLE_ENV_FILE=1 RABBITMQ_USER= RABBITMQ_PASSWORD= docker compose -f compose.rabbitmq.yaml config --quiet`

```text
error while interpolating services.rabbitmq.environment.RABBITMQ_DEFAULT_PASS: required variable RABBITMQ_PASSWORD is missing a value: RABBITMQ_PASSWORD must be set
error while interpolating services.rabbitmq.environment.RABBITMQ_DEFAULT_USER: required variable RABBITMQ_USER is missing a value: RABBITMQ_USER must be set
error while interpolating services.rabbitmq-init.environment.RABBITMQ_PASSWORD: required variable RABBITMQ_PASSWORD is missing a value: RABBITMQ_PASSWORD must be set
error while interpolating services.rabbitmq-init.environment.RABBITMQ_USER: required variable RABBITMQ_USER is missing a value: RABBITMQ_USER must be set

exit=1
```

### 3. Live containers and protected identities

`docker compose [all six overlays] ps -a`

```text
NAME                      IMAGE                              COMMAND                  SERVICE         CREATED          STATUS                      PORTS
labmesh-api-gateway-1     labmesh-api-gateway                "/docker-entrypoint.…"   api-gateway     4 hours ago      Up 4 hours (healthy)        127.0.0.1:8080->8080/tcp
labmesh-auth-service-1    labmesh-auth-service               "docker-entrypoint.s…"   auth-service    4 hours ago      Up 4 hours                  3000/tcp
labmesh-kafka-1           apache/kafka:3.9.2                 "/__cacert_entrypoin…"   kafka           19 minutes ago   Up 19 minutes (healthy)     127.0.0.1:9094->9094/tcp
labmesh-kafka-init-1      apache/kafka:3.9.2                 "/__cacert_entrypoin…"   kafka-init      19 minutes ago   Exited (0) 19 minutes ago
labmesh-mongodb-1         mongo:7.0.14                       "docker-entrypoint.s…"   mongodb         4 hours ago      Up 4 hours (healthy)        127.0.0.1:27018->27017/tcp
labmesh-mongodb-init-1    mongo:7.0.14                       "docker-entrypoint.s…"   mongodb-init    4 hours ago      Exited (0) 4 hours ago
labmesh-rabbitmq-1        rabbitmq:4.0.9-management-alpine   "docker-entrypoint.s…"   rabbitmq        3 minutes ago    Up 3 minutes (healthy)      127.0.0.1:5673->5672/tcp, 127.0.0.1:15673->15672/tcp
labmesh-rabbitmq-init-1   rabbitmq:4.0.9-management-alpine   "docker-entrypoint.s…"   rabbitmq-init   3 minutes ago    Exited (0) 3 minutes ago
labmesh-redis-1           redis:7.4.2-alpine                 "docker-entrypoint.s…"   redis           3 hours ago      Up 3 hours (healthy)        127.0.0.1:6379->6379/tcp

exit=0
```

`docker inspect [five protected containers] --format {{.Name}} {{.Id}} {{.State.StartedAt}}`

```text
/labmesh-mongodb-1 dab779d5b6773c578730e793153ae671b91ef6a92bd281111aff644a18e86e60 2026-12-01T21:31:51.779246619Z
/labmesh-auth-service-1 65db84544bffc3a95944b013c719a9ca387ae8637791a1ea22c13aaba5e48d20 2026-12-01T21:31:56.152374507Z
/labmesh-api-gateway-1 c3e4dca12a68f7afacf28430d8474eff8ee67b10a95b1ef262b098df9e8846c6 2026-12-01T21:31:51.58818598Z
/labmesh-redis-1 e97b531f8f0aff896b2a8c3d10a6da044a708e970fb5abcff8d22ae803713c77 2026-12-01T22:07:40.466347025Z
/labmesh-kafka-1 9c234d514d5bc4885fe136c1bdc90833a8b7e53a3a307ead2b7958149aff541a 2026-12-02T00:55:29.155725506Z

exit=0
```

Pre-start IDs and StartedAt values were identical to this output.

### 4. Version and node

`rabbitmqctl version`

```text
4.0.9

exit=0
```

`rabbitmqctl status`

```text
Status of node rabbit@rabbitmq ...
[]
Runtime

OS PID: 1
OS: Linux
Uptime (seconds): 219
Is under maintenance?: false
RabbitMQ version: 4.0.9
RabbitMQ release series support status: see https://www.rabbitmq.com/release-information
Node name: rabbit@rabbitmq
Erlang configuration: Erlang/OTP 27 [erts-15.2.7.15] [source] [64-bit] [smp:20:20] [ds:20:20:10] [async-threads:1] [jit:ns]
Crypto library: OpenSSL 3.5.9 29 Sep 2026
Erlang processes: 466 used, 1048576 limit
Scheduler run queue: 1
Cluster heartbeat timeout (net_ticktime): 60

Plugins

Enabled plugin file: /etc/rabbitmq/enabled_plugins
Enabled plugins:

 * rabbitmq_prometheus
 * accept
 * prometheus
 * rabbitmq_management
 * rabbitmq_management_agent
 * rabbitmq_web_dispatch
 * amqp_client
 * cowboy
 * cowlib
 * oauth2_client
 * jose

Data directory

Node data directory: /var/lib/rabbitmq/mnesia/rabbit@rabbitmq
Raft data directory: /var/lib/rabbitmq/mnesia/rabbit@rabbitmq/quorum/rabbit@rabbitmq

Config files

 * /etc/rabbitmq/rabbitmq.conf
 * /etc/rabbitmq/conf.d/10-defaults.conf

Log file(s)

 * <stdout>

Alarms

(none)

Tags

(none)

Memory

Total memory used: 0.1287 gb
Calculation strategy: rss
Memory high watermark setting: 0.6 of available memory, computed to: 7.4369 gb

reserved_unallocated: 0.0443 gb (34.42 %)
other_system: 0.0272 gb (21.12 %)
code: 0.0235 gb (18.27 %)
other_proc: 0.0155 gb (12.07 %)
allocated_unused: 0.0124 gb (9.63 %)
metrics: 0.0024 gb (1.85 %)
atom: 0.0011 gb (0.89 %)
plugins: 0.0008 gb (0.63 %)
other_ets: 0.0006 gb (0.44 %)
msg_index: 0.0004 gb (0.33 %)
mgmt_db: 0.0002 gb (0.13 %)
mnesia: 0.0001 gb (0.07 %)
metadata_store: 0.0001 gb (0.05 %)
binary: 0.0001 gb (0.04 %)
queue_procs: 0.0 gb (0.02 %)
quorum_ets: 0.0 gb (0.02 %)
metadata_store_ets: 0.0 gb (0.01 %)
connection_other: 0.0 gb (0.0 %)
quorum_queue_procs: 0.0 gb (0.0 %)
quorum_queue_dlx_procs: 0.0 gb (0.0 %)
stream_queue_procs: 0.0 gb (0.0 %)
stream_queue_replica_reader_procs: 0.0 gb (0.0 %)
connection_readers: 0.0 gb (0.0 %)
connection_writers: 0.0 gb (0.0 %)
connection_channels: 0.0 gb (0.0 %)
stream_queue_coordinator_procs: 0.0 gb (0.0 %)

File Descriptors

Total: 0, limit: 1048479

Free Disk Space

Low free disk space watermark: 0.05 gb
Free disk space: 1009.4635 gb

Totals

Connection count: 0
Queue count: 4
Virtual host count: 1

Listeners

Interface: [::], port: 15672, protocol: http, purpose: HTTP API
Interface: [::], port: 15692, protocol: http/prometheus, purpose: Prometheus exporter API over HTTP
Interface: [::], port: 25672, protocol: clustering, purpose: inter-node and CLI tool communication
Interface: [::], port: 5672, protocol: amqp, purpose: AMQP 0-9-1 and AMQP 1.0

exit=0
```

### 5. User isolation and Management authentication

`rabbitmqctl list_users`

```text
Listing users ...
user	tags
labmesh_rabbit_user	[administrator]

exit=0
```

`GET /api/whoami as guest:guest`

```text
HTTP 401
```

`GET /api/whoami as configured non-guest (credential suppressed)`

```text
HTTP 200
```

### 6. Exchanges

`rabbitmqctl list_exchanges name type durable auto_delete`

```text
Listing exchanges for vhost / ...
name	type	durable	auto_delete
labmesh.jobs.direct	direct	true	false
amq.topic	topic	true	false
	direct	true	false
amq.direct	direct	true	false
amq.rabbitmq.trace	topic	true	false
amq.match	headers	true	false
labmesh.jobs.dlx	direct	true	false
amq.headers	headers	true	false
amq.fanout	fanout	true	false

exit=0
```

### 7. Queues and dead-letter arguments

`rabbitmqctl list_queues name durable auto_delete arguments`

```text
Timeout: 60.0 seconds ...
Listing queues for vhost / ...
name	durable	auto_delete	arguments
cancel-job-queue	true	false	[{"x-dead-letter-exchange","labmesh.jobs.dlx"},{"x-dead-letter-routing-key","job.dead"},{"x-queue-type","classic"}]
dead-letter-queue	true	false	[{"x-queue-type","classic"}]
retry-job-queue	true	false	[{"x-dead-letter-exchange","labmesh.jobs.dlx"},{"x-dead-letter-routing-key","job.dead"},{"x-queue-type","classic"}]
execute-job-queue	true	false	[{"x-dead-letter-exchange","labmesh.jobs.dlx"},{"x-dead-letter-routing-key","job.dead"},{"x-queue-type","classic"}]

exit=0
```

### 8. Bindings

`rabbitmqctl list_bindings source_name destination_name routing_key`

```text
Listing bindings for vhost /...
source_name	destination_name	routing_key
	cancel-job-queue	cancel-job-queue
	dead-letter-queue	dead-letter-queue
	retry-job-queue	retry-job-queue
	execute-job-queue	execute-job-queue
labmesh.jobs.direct	cancel-job-queue	job.cancel
labmesh.jobs.direct	execute-job-queue	job.execute
labmesh.jobs.direct	retry-job-queue	job.retry
labmesh.jobs.dlx	dead-letter-queue	job.dead

exit=0
```

### 9. Idempotent reimport

`docker compose [all six overlays] run --rm --no-deps rabbitmq-init`

```text
cancel-job-queue
dead-letter-queue
execute-job-queue
retry-job-queue
 Container labmesh-rabbitmq-init-run-6db7b4314352 Creating
 Container labmesh-rabbitmq-init-run-6db7b4314352 Created

exit=0
```

`queues after reimport`

```text
Timeout: 60.0 seconds ...
Listing queues for vhost / ...
name
cancel-job-queue
dead-letter-queue
retry-job-queue
execute-job-queue

exit=0
```

`bindings after reimport`

```text
Listing bindings for vhost /...
source_name	destination_name	routing_key
	cancel-job-queue	cancel-job-queue
	dead-letter-queue	dead-letter-queue
	retry-job-queue	retry-job-queue
	execute-job-queue	execute-job-queue
labmesh.jobs.direct	cancel-job-queue	job.cancel
labmesh.jobs.direct	execute-job-queue	job.execute
labmesh.jobs.direct	retry-job-queue	job.retry
labmesh.jobs.dlx	dead-letter-queue	job.dead

exit=0
```

`exchanges after reimport`

```text
Listing exchanges for vhost / ...
name	type	durable	auto_delete
labmesh.jobs.direct	direct	true	false
amq.topic	topic	true	false
	direct	true	false
amq.direct	direct	true	false
amq.rabbitmq.trace	topic	true	false
amq.match	headers	true	false
labmesh.jobs.dlx	direct	true	false
amq.headers	headers	true	false
amq.fanout	fanout	true	false
exit=0
```

### 10. Persistence

`docker volume inspect labmesh_rabbitmq_data --format {{.Name}} {{.Mountpoint}}`

```text
labmesh_rabbitmq_data /var/lib/docker/volumes/labmesh_rabbitmq_data/_data

exit=0
```

`ls /var/lib/rabbitmq/mnesia`

```text
rabbit@rabbitmq
rabbit@rabbitmq-feature_flags
rabbit@rabbitmq-plugins-expand
rabbit@rabbitmq.pid

exit=0
```

### 11. Internal network reachability

`api-gateway nc -zv rabbitmq 5672`

```text
rabbitmq (172.19.0.7:5672) open

exit=0
```

### 12. Scope, syntax, non-regression, repository quality

`rg -n -i amqplib|rascal|rabbitmq package.json services workers api-gateway`

```text

exit=1
```

`LF and definition secret-key checks`

```text
init-topology.sh CR bytes: 0
definitions keys: exchanges, queues, bindings
users key: false
password key: false
```

`GET /health`

```text
HTTP 200 {"status":"ok","service":"api-gateway"}
```

`GET /api/v1/auth/health/ready`

```text
HTTP 200 {"status":"ok","service":"auth-service","database":"connected","timestamp":"2026-12-02T01:15:17.972Z"}
```

`Redis authenticated ping`

```text
PONG

exit=0
```

`Kafka topic list`

```text
job-events
request-events
resource-events
user-events

exit=0
```

`git check-ignore -v .env`

```text
.gitignore:5:.env	.env

exit=0
```

### Repository quality checks (verbatim)

`npm.cmd test`

```text

> labmesh@0.1.0 test
> npm run test --workspace=@labmesh/auth-service && node --test test/**/*.test.js


> @labmesh/auth-service@0.1.0 test
> node --test test/**/*.test.js

▶ Auth Service Shell HTTP API Tests
  ✔ GET /health/live returns HTTP 200 and process status without database query (18.3818ms)
  ✔ GET /health/ready returns HTTP 200 when database readiness check succeeds (Stubbed Checker) (3.9618ms)
  ✔ GET /health/ready returns HTTP 503 when database is unavailable (Stubbed Checker) (2.5985ms)
  ✔ Unknown route returns consistent HTTP 404 JSON error response (2.6693ms)
✔ Auth Service Shell HTTP API Tests (28.296ms)
▶ Environment Configuration Validation (loadEnv)
  ✔ loads valid configuration with defaults (1.1608ms)
  ✔ parses custom valid values (0.1096ms)
  ✔ fails when MONGODB_URI is missing or empty (0.3132ms)
  ✔ fails when PORT is invalid (0.1125ms)
  ✔ fails when NODE_ENV is invalid (0.1016ms)
  ✔ fails when timeouts are not positive integers (0.1332ms)
✔ Environment Configuration Validation (loadEnv) (2.5974ms)
▶ URI Masking Utility (sanitizeMongoUri)
  ✔ masks user credentials in MongoDB connection string (0.1839ms)
  ✔ leaves URI without credentials unmasked (0.1162ms)
  ✔ returns empty string for null or non-string input (0.0821ms)
✔ URI Masking Utility (sanitizeMongoUri) (0.5414ms)
{"level":30,"time":"2026-12-02T01:15:52.764Z","service":"auth-service","name":"auth-service","event":"db_connecting","attempt":1,"targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","timeoutMs":100,"msg":"Initiating MongoDB connection (attempt 1)"}
{"level":40,"time":"2026-12-02T01:15:52.887Z","service":"auth-service","name":"auth-service","event":"db_disconnected","msg":"MongoDB connection lost"}
▶ MongoDB Connection Retry Logic
  ✔ schedules retry and reports not ready when initial connection is unreachable (125.8044ms)
{"level":40,"time":"2026-12-02T01:15:52.888Z","service":"auth-service","name":"auth-service","event":"db_connection_attempt_failed","attempt":1,"errName":"MongooseServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","msg":"MongoDB connection attempt 1 failed"}
{"level":30,"time":"2026-12-02T01:15:52.888Z","service":"auth-service","name":"auth-service","event":"db_retry_scheduled","nextAttempt":2,"retryIntervalMs":200,"msg":"Scheduling next MongoDB connection attempt in 200ms"}
{"level":30,"time":"2026-12-02T01:15:52.889Z","service":"auth-service","name":"auth-service","event":"db_connecting","attempt":1,"targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","timeoutMs":100,"msg":"Initiating MongoDB connection (attempt 1)"}
{"level":50,"time":"2026-12-02T01:15:52.891Z","service":"auth-service","name":"auth-service","event":"db_error","errName":"MongoServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","msg":"MongoDB connection error occurred"}
{"level":40,"time":"2026-12-02T01:15:52.996Z","service":"auth-service","name":"auth-service","event":"db_disconnected","msg":"MongoDB connection lost"}
  ✔ stops retries and clears timer when stopDbConnectionRetries is called (107.1347ms)
  ✔ prevents new connection attempts once shutdown has begun (0.3244ms)
✔ MongoDB Connection Retry Logic (233.9591ms)
{"level":40,"time":"2026-12-02T01:15:52.996Z","service":"auth-service","name":"auth-service","event":"db_connection_attempt_failed","attempt":1,"errName":"MongooseServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","msg":"MongoDB connection attempt 1 failed"}
{"level":30,"time":"2026-12-02T01:15:52.996Z","service":"auth-service","name":"auth-service","event":"db_retry_scheduled","nextAttempt":2,"retryIntervalMs":500,"msg":"Scheduling next MongoDB connection attempt in 500ms"}
{"level":50,"time":"2026-12-02T01:15:52.997Z","service":"auth-service","name":"auth-service","event":"db_error","errName":"MongoServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","msg":"MongoDB connection error occurred"}
ℹ tests 16
ℹ suites 4
ℹ pass 16
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 754.4463
▶ Transaction Target Validation (resolveAndValidateTarget)
  ✔ requires an explicitly configured MONGO_HOST_PORT and rejects missing or empty values (1.3173ms)
  ✔ rejects invalid or non-integer MONGO_HOST_PORT values (0.1767ms)
  ✔ constructs safe loopback target with configured port and exact test database (0.1163ms)
  ✔ completely ignores application MONGODB_URI (0.1236ms)
  ✔ accepts valid TRANSACTION_VERIFY_MONGODB_URI matching loopback, port, and exact database (0.1599ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI targeting non-loopback hosts or remote IPs (0.1595ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI when port conflicts with MONGO_HOST_PORT (0.1307ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI when database is not exactly labmesh_tx_verify (0.1321ms)
  ✔ rejects malformed or invalid protocol URIs (0.1238ms)
✔ Transaction Target Validation (resolveAndValidateTarget) (3.1697ms)
ℹ tests 9
ℹ suites 1
ℹ pass 9
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 65.1509
exit=0
```

`npm.cmd run lint`

```text

> labmesh@0.1.0 lint
> eslint .
exit=0
```

`npm.cmd run format:check`

```text

> labmesh@0.1.0 format:check
> prettier --check "**/*.{js,mjs,json,md,yml,yaml}"

Checking formatting...
All matched files use Prettier code style!
exit=0
```

`git diff --check`

```text
warning: in the working copy of '.env.example', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'docs/PROJECT_PHASES.md', LF will be replaced by CRLF the next time Git touches it
exit=0
```

`git status --short --untracked-files=all`

```text
 M .env.example
 M README.md
 M docs/PROJECT_PHASES.md
?? compose.rabbitmq.yaml
?? docs/phase-reports/phase-7-report.md
?? infra/rabbitmq/README.md
?? infra/rabbitmq/definitions.json
?? infra/rabbitmq/init-topology.sh
?? infra/rabbitmq/rabbitmq.conf
exit=0
```
