# Phase 8 ? Full Compose Integration and Configuration Report

Verdict: **PASS**. The authenticated root Compose stack is live on `labmesh_network` with 13 healthy long-running containers and three successful one-shot initializers. No persistent volume was deleted or reset.

## Implementation

- Root `compose.yaml` is the sole canonical Compose file; no top-level `name:` or `container_name` fields.
- All 16 services attach to `labmesh_network`. The four active volume names are pinned exactly.
- Seven services receive only their own MongoDB URI. The worker receives no MongoDB credentials.
- Five overlays were retired after the fresh-compose script and current documentation references were updated. Historical reports were not edited.
- The isolated fresh-compose script was not executed.

## Verbatim sanitized live evidence

### Compose and container status

`docker compose config --quiet`

```text

exit=0
```

`docker compose config --services`

```text
mongodb
mongodb-init
request-service
scheduler-service
job-service
notification-service
execution-worker
kafka
kafka-init
resource-service
auth-service
audit-service
api-gateway
redis
rabbitmq
rabbitmq-init
exit=0
```

`docker compose ps -a`

```text
NAME                             IMAGE                              COMMAND                  SERVICE                CREATED         STATUS                     PORTS
labmesh-api-gateway-1            labmesh-api-gateway                "/docker-entrypoint.…"   api-gateway            3 minutes ago   Up 2 minutes (healthy)     127.0.0.1:8080->8080/tcp
labmesh-audit-service-1          labmesh-audit-service              "docker-entrypoint.s…"   audit-service          3 minutes ago   Up 2 minutes (healthy)     3006/tcp
labmesh-auth-service-1           labmesh-auth-service               "docker-entrypoint.s…"   auth-service           3 minutes ago   Up 2 minutes (healthy)     3000/tcp
labmesh-execution-worker-1       labmesh-execution-worker           "docker-entrypoint.s…"   execution-worker       3 minutes ago   Up 3 minutes (healthy)     3100/tcp
labmesh-job-service-1            labmesh-job-service                "docker-entrypoint.s…"   job-service            3 minutes ago   Up 2 minutes (healthy)     3004/tcp
labmesh-kafka-1                  apache/kafka:3.9.2                 "/__cacert_entrypoin…"   kafka                  3 minutes ago   Up 3 minutes (healthy)     127.0.0.1:9094->9094/tcp
labmesh-kafka-init-1             apache/kafka:3.9.2                 "/__cacert_entrypoin…"   kafka-init             3 minutes ago   Exited (0) 3 minutes ago
labmesh-mongodb-1                mongo:7.0.14                       "docker-entrypoint.s…"   mongodb                3 minutes ago   Up 3 minutes (healthy)     127.0.0.1:27018->27017/tcp
labmesh-mongodb-init-1           mongo:7.0.14                       "docker-entrypoint.s…"   mongodb-init           3 minutes ago   Exited (0) 2 minutes ago
labmesh-notification-service-1   labmesh-notification-service       "docker-entrypoint.s…"   notification-service   3 minutes ago   Up 2 minutes (healthy)     3005/tcp
labmesh-rabbitmq-1               rabbitmq:4.0.9-management-alpine   "docker-entrypoint.s…"   rabbitmq               3 minutes ago   Up 3 minutes (healthy)     127.0.0.1:5673->5672/tcp, 127.0.0.1:15673->15672/tcp
labmesh-rabbitmq-init-1          rabbitmq:4.0.9-management-alpine   "docker-entrypoint.s…"   rabbitmq-init          3 minutes ago   Exited (0) 3 minutes ago
labmesh-redis-1                  redis:7.4.2-alpine                 "docker-entrypoint.s…"   redis                  3 minutes ago   Up 3 minutes (healthy)     127.0.0.1:6379->6379/tcp
labmesh-request-service-1        labmesh-request-service            "docker-entrypoint.s…"   request-service        3 minutes ago   Up 2 minutes (healthy)     3001/tcp
labmesh-resource-service-1       labmesh-resource-service           "docker-entrypoint.s…"   resource-service       3 minutes ago   Up 2 minutes (healthy)     3002/tcp
labmesh-scheduler-service-1      labmesh-scheduler-service          "docker-entrypoint.s…"   scheduler-service      3 minutes ago   Up 2 minutes (healthy)     3003/tcp
exit=0
```

### Dedicated network and preserved volumes

`docker network ls --filter name=labmesh`

```text
NETWORK ID     NAME              DRIVER    SCOPE
2432134a779d   labmesh_default   bridge    local
a4ba85e05744   labmesh_network   bridge    local
exit=0
```

`docker network inspect labmesh_network --format {{.Name}} {{len .Containers}}`

```text
labmesh_network 13
exit=0
```

`docker volume ls --filter name=labmesh`

```text
DRIVER    VOLUME NAME
local     labmesh_kafka_data
local     labmesh_mongo_data
local     labmesh_mongodb_data
local     labmesh_rabbitmq_data
local     labmesh_redis_data
exit=0
```

`docker inspect --format {{json .Mounts}} [four persistent services]`

```text
mongodb: labmesh_mongodb_data mounted=true
redis: labmesh_redis_data mounted=true
kafka: labmesh_kafka_data mounted=true
rabbitmq: labmesh_rabbitmq_data mounted=true
exit=0
```

### Gateway and seven authenticated database readiness routes

`HTTP readiness probe (gateway and seven /api/v1/* routes)`

```text
/health: HTTP 200, service=api-gateway, database=-, request-id=present
/api/v1/auth/health/ready: HTTP 200, service=auth-service, database=connected, request-id=present
/api/v1/requests/health/ready: HTTP 200, service=request-service, database=connected, request-id=present
/api/v1/resources/health/ready: HTTP 200, service=resource-service, database=connected, request-id=present
/api/v1/scheduling/health/ready: HTTP 200, service=scheduler-service, database=connected, request-id=present
/api/v1/jobs/health/ready: HTTP 200, service=job-service, database=connected, request-id=present
/api/v1/notifications/health/ready: HTTP 200, service=notification-service, database=connected, request-id=present
/api/v1/audit/health/ready: HTTP 200, service=audit-service, database=connected, request-id=present
exit=0
```

### Broker and worker non-regression

`docker compose exec -T redis sh -c REDISCLI_AUTH=... redis-cli ping`

```text
PONG
exit=0
```

`docker compose exec -T kafka kafka-topics.sh --list`

```text
job-events
request-events
resource-events
user-events
exit=0
```

`docker compose exec -T rabbitmq rabbitmqctl list_queues name durable`

```text
Timeout: 60.0 seconds ...
Listing queues for vhost / ...
name	durable
cancel-job-queue	true
dead-letter-queue	true
retry-job-queue	true
execute-job-queue	true
exit=0
```

`docker compose exec -T execution-worker node -e [ready probe]`

```text
worker ready HTTP 200
exit=0
```

### Temporary worker scaling

`docker compose up -d --no-deps --scale execution-worker=2 execution-worker`

```text
Container labmesh-execution-worker-1 Running
Container labmesh-execution-worker-2 Creating
Container labmesh-execution-worker-2 Created
Container labmesh-execution-worker-2 Starting
Container labmesh-execution-worker-2 Started
scale_two_exit=0
```

Both worker replicas subsequently reported `(healthy)` in `docker compose ps execution-worker`.

`docker compose up -d --no-deps --scale execution-worker=1 execution-worker`

```text
Container labmesh-execution-worker-1 Running
Container labmesh-execution-worker-2 Stopping
Container labmesh-execution-worker-2 Stopped
Container labmesh-execution-worker-2 Removing
Container labmesh-execution-worker-2 Removed
scale_one_exit=0
```

## Static isolation and repository checks

```text
Static Compose assertions PASS: 16 services, dedicated network, four exact volume names, unchanged Redis command, per-service DB isolation, stateless worker.
```

`npm.cmd test`

```text

> labmesh@0.1.0 test
> npm run test --workspace=@labmesh/auth-service && node --test test/**/*.test.js


> @labmesh/auth-service@0.1.0 test
> node --test test/**/*.test.js

▶ Auth Service Shell HTTP API Tests
  ✔ GET /health/live returns HTTP 200 and process status without database query (15.5223ms)
  ✔ GET /health/ready returns HTTP 200 when database readiness check succeeds (Stubbed Checker) (3.9571ms)
  ✔ GET /health/ready returns HTTP 503 when database is unavailable (Stubbed Checker) (2.7777ms)
  ✔ Unknown route returns consistent HTTP 404 JSON error response (2.5217ms)
✔ Auth Service Shell HTTP API Tests (25.4497ms)
▶ Environment Configuration Validation (loadEnv)
  ✔ loads valid configuration with defaults (1.0742ms)
  ✔ parses custom valid values (0.1209ms)
  ✔ fails when MONGODB_URI is missing or empty (0.3027ms)
  ✔ fails when PORT is invalid (0.1102ms)
  ✔ fails when NODE_ENV is invalid (0.0865ms)
  ✔ fails when timeouts are not positive integers (0.1184ms)
✔ Environment Configuration Validation (loadEnv) (2.4874ms)
▶ URI Masking Utility (sanitizeMongoUri)
  ✔ masks user credentials in MongoDB connection string (0.1618ms)
  ✔ leaves URI without credentials unmasked (0.1049ms)
  ✔ returns empty string for null or non-string input (0.0743ms)
✔ URI Masking Utility (sanitizeMongoUri) (0.4827ms)
{"level":30,"time":"2026-12-02T01:38:44.014Z","service":"auth-service","name":"auth-service","event":"db_connecting","attempt":1,"targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","timeoutMs":100,"msg":"Initiating MongoDB connection (attempt 1)"}
{"level":40,"time":"2026-12-02T01:38:44.136Z","service":"auth-service","name":"auth-service","event":"db_disconnected","msg":"MongoDB connection lost"}
▶ MongoDB Connection Retry Logic
  ✔ schedules retry and reports not ready when initial connection is unreachable (123.4544ms)
{"level":40,"time":"2026-12-02T01:38:44.136Z","service":"auth-service","name":"auth-service","event":"db_connection_attempt_failed","attempt":1,"errName":"MongooseServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","msg":"MongoDB connection attempt 1 failed"}
{"level":30,"time":"2026-12-02T01:38:44.136Z","service":"auth-service","name":"auth-service","event":"db_retry_scheduled","nextAttempt":2,"retryIntervalMs":200,"msg":"Scheduling next MongoDB connection attempt in 200ms"}
{"level":30,"time":"2026-12-02T01:38:44.137Z","service":"auth-service","name":"auth-service","event":"db_connecting","attempt":1,"targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","timeoutMs":100,"msg":"Initiating MongoDB connection (attempt 1)"}
{"level":50,"time":"2026-12-02T01:38:44.138Z","service":"auth-service","name":"auth-service","event":"db_error","errName":"MongoServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","msg":"MongoDB connection error occurred"}
{"level":40,"time":"2026-12-02T01:38:44.243Z","service":"auth-service","name":"auth-service","event":"db_disconnected","msg":"MongoDB connection lost"}
  ✔ stops retries and clears timer when stopDbConnectionRetries is called (106.4802ms)
  ✔ prevents new connection attempts once shutdown has begun (0.3052ms)
✔ MongoDB Connection Retry Logic (230.932ms)
{"level":40,"time":"2026-12-02T01:38:44.243Z","service":"auth-service","name":"auth-service","event":"db_connection_attempt_failed","attempt":1,"errName":"MongooseServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","msg":"MongoDB connection attempt 1 failed"}
{"level":30,"time":"2026-12-02T01:38:44.243Z","service":"auth-service","name":"auth-service","event":"db_retry_scheduled","nextAttempt":2,"retryIntervalMs":500,"msg":"Scheduling next MongoDB connection attempt in 500ms"}
{"level":50,"time":"2026-12-02T01:38:44.244Z","service":"auth-service","name":"auth-service","event":"db_error","errName":"MongoServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","msg":"MongoDB connection error occurred"}
ℹ tests 16
ℹ suites 4
ℹ pass 16
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 755.3253
▶ Transaction Target Validation (resolveAndValidateTarget)
  ✔ requires an explicitly configured MONGO_HOST_PORT and rejects missing or empty values (1.1974ms)
  ✔ rejects invalid or non-integer MONGO_HOST_PORT values (0.1805ms)
  ✔ constructs safe loopback target with configured port and exact test database (0.109ms)
  ✔ completely ignores application MONGODB_URI (0.0825ms)
  ✔ accepts valid TRANSACTION_VERIFY_MONGODB_URI matching loopback, port, and exact database (0.1574ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI targeting non-loopback hosts or remote IPs (0.1487ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI when port conflicts with MONGO_HOST_PORT (0.1138ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI when database is not exactly labmesh_tx_verify (0.1256ms)
  ✔ rejects malformed or invalid protocol URIs (0.1204ms)
✔ Transaction Target Validation (resolveAndValidateTarget) (2.9306ms)
ℹ tests 9
ℹ suites 1
ℹ pass 9
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 60.1387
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
warning: in the working copy of 'README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'api-gateway/README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'compose.yaml', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'docs/PROJECT_PHASES.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'infra/kafka/README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'infra/rabbitmq/README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'infra/redis/README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'scripts/mongodb/verify-fresh-compose.ps1', LF will be replaced by CRLF the next time Git touches it
exit=0
```

`git status --short --untracked-files=all`

```text
 M README.md
 D compose.auth.yaml
 D compose.gateway.yaml
 D compose.kafka.yaml
 D compose.rabbitmq.yaml
 D compose.redis.yaml
 M compose.yaml
 M docs/PROJECT_PHASES.md
 M infra/kafka/README.md
 M infra/rabbitmq/README.md
 M infra/redis/README.md
 M scripts/mongodb/verify-fresh-compose.ps1
?? docs/phase-reports/phase-8-report.md
?? services/auth-service/.env.example
exit=0
```

## Gap-closure read-only verification

Root `.env.example` now provides uncommented placeholders for every required Compose variable. All seven service templates use the standard MongoDB host port and contain only commented future broker settings; the worker template contains commented RabbitMQ and Redis settings. The requested MongoDB verifier read local credentials internally; no local `.env` value was printed or changed. No container was started, stopped, recreated, or restarted, and no volume was changed.

`node scripts/mongodb/verify-auth.mjs`

```text
[verify-auth] PASS: unauthenticated listing denied
[verify-auth] PASS: admin account authenticated with root role
[verify-auth] PASS: labmesh_auth_user can list only labmesh_auth
[verify-auth] PASS: labmesh_request_user can list only labmesh_requests
[verify-auth] PASS: labmesh_resource_user can list only labmesh_resources
[verify-auth] PASS: labmesh_scheduler_user can list only labmesh_scheduler
[verify-auth] PASS: labmesh_job_user can list only labmesh_jobs
[verify-auth] PASS: labmesh_notification_user can list only labmesh_notifications
[verify-auth] PASS: labmesh_audit_user can list only labmesh_audit
exit=0
```

`docker compose exec -T rabbitmq rabbitmqctl list_users`

```text
Listing users ...
user	tags
labmesh_rabbit_user	[administrator]
exit=0
```

`GET seven gateway liveness routes`

```text
/api/v1/auth/health/live: HTTP 200; X-Request-ID: present
/api/v1/requests/health/live: HTTP 200; X-Request-ID: present
/api/v1/resources/health/live: HTTP 200; X-Request-ID: present
/api/v1/scheduling/health/live: HTTP 200; X-Request-ID: present
/api/v1/jobs/health/live: HTTP 200; X-Request-ID: present
/api/v1/notifications/health/live: HTTP 200; X-Request-ID: present
/api/v1/audit/health/live: HTTP 200; X-Request-ID: present
exit=0
```

`Direct host-port negative probes`

```text
127.0.0.1:3000: connection refused/failure (code=10035)
127.0.0.1:3001: connection refused/failure (code=10035)
127.0.0.1:3002: connection refused/failure (code=10035)
127.0.0.1:3003: connection refused/failure (code=10035)
127.0.0.1:3004: connection refused/failure (code=10035)
127.0.0.1:3005: connection refused/failure (code=10035)
127.0.0.1:3006: connection refused/failure (code=10035)
127.0.0.1:3100: connection refused/failure (code=10035)
exit=0
```

`docker compose logs --tail=20 api-gateway`

```text
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 105 rt=0.003 uct=0.000 urt=0.003 req_id=a973b20828b91acb486c546cc6fce853
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 106 rt=0.003 uct=0.000 urt=0.002 req_id=a6e715cccf90847d29dac81be0fe128e
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 107 rt=0.002 uct=0.000 urt=0.002 req_id=a3cf2431d03d3a2cb6b1de79d461bb56
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 101 rt=0.002 uct=0.000 urt=0.002 req_id=42bbd3b0070e3f6eccd8e851c73fe7c3
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 110 rt=0.002 uct=0.001 urt=0.003 req_id=6c2c3350fb912d0865dbb80899b6a3eb
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 103 rt=0.003 uct=0.000 urt=0.003 req_id=9170bdb0293691224bdf3e32a4b6d412
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 102 rt=0.002 uct=0.000 urt=0.001 req_id=a7177b254e671667cbd1d2cbaebd1118
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 105 rt=0.001 uct=0.000 urt=0.001 req_id=fa97d7973ca180a444de141b93d553b8
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 106 rt=0.001 uct=0.000 urt=0.001 req_id=ac54043672cf49dc1d7baa8f5f13096b
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 107 rt=0.002 uct=0.000 urt=0.001 req_id=4f3b6d040dc787d8c48bd63f464ce048
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 101 rt=0.001 uct=0.000 urt=0.001 req_id=4f85fa5b821987fef9ad9442ecc23a7b
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 110 rt=0.001 uct=0.001 urt=0.002 req_id=e900cca2107a881ed303023ec71577a4
api-gateway-1  | 172.20.0.1 - GET /health/ready 200 103 rt=0.001 uct=0.001 urt=0.002 req_id=ac835cb42d58966434a251854565719e
api-gateway-1  | 172.20.0.1 - GET /health/live 200 99 rt=0.001 uct=0.000 urt=0.001 req_id=83ab6f3d1a2e6f453debd81c96dcb7a4
api-gateway-1  | 172.20.0.1 - GET /health/live 200 102 rt=0.001 uct=0.001 urt=0.001 req_id=a2a3d795edb68d17f216a8dc633b7094
api-gateway-1  | 172.20.0.1 - GET /health/live 200 103 rt=0.000 uct=0.001 urt=0.001 req_id=1f929a0a05bc92890e9419a69a2ae500
api-gateway-1  | 172.20.0.1 - GET /health/live 200 104 rt=0.001 uct=0.000 urt=0.001 req_id=c2ef1f4b3fd0d248c05d92774f35eca1
api-gateway-1  | 172.20.0.1 - GET /health/live 200 98 rt=0.000 uct=0.001 urt=0.001 req_id=6d922c28e588d2b2b2090104b29b6f11
api-gateway-1  | 172.20.0.1 - GET /health/live 200 107 rt=0.001 uct=0.000 urt=0.001 req_id=cc808b73712f1e69b605092868e752cf
api-gateway-1  | 172.20.0.1 - GET /health/live 200 100 rt=0.001 uct=0.000 urt=0.001 req_id=9b2d5813572c51735e2bd55e52515683
exit=0
```

Gateway log DNS/syntax error scan: PASS

`rg -n -i redis|ioredis|kafkajs|amqplib|rascal package.json services workers api-gateway`

```text

exit=1
```

`git check-ignore -v .env infra/mongodb/keyfile`

```text
.gitignore:5:.env	.env
.gitignore:12:infra/mongodb/keyfile	infra/mongodb/keyfile
exit=0
```

`rg -n -i compose.<retired-overlay>.yaml [active docs and scripts]`

```text

exit=1
```

### Gap-closure repository checks (verbatim)

`npm.cmd test`

```text

> labmesh@0.1.0 test
> npm run test --workspace=@labmesh/auth-service && node --test test/**/*.test.js


> @labmesh/auth-service@0.1.0 test
> node --test test/**/*.test.js

â–¶ Auth Service Shell HTTP API Tests
  âœ” GET /health/live returns HTTP 200 and process status without database query (15.4851ms)
  âœ” GET /health/ready returns HTTP 200 when database readiness check succeeds (Stubbed Checker) (3.9898ms)
  âœ” GET /health/ready returns HTTP 503 when database is unavailable (Stubbed Checker) (2.6024ms)
  âœ” Unknown route returns consistent HTTP 404 JSON error response (2.3917ms)
âœ” Auth Service Shell HTTP API Tests (25.1475ms)
â–¶ Environment Configuration Validation (loadEnv)
  âœ” loads valid configuration with defaults (1.0379ms)
  âœ” parses custom valid values (0.1055ms)
  âœ” fails when MONGODB_URI is missing or empty (0.3111ms)
  âœ” fails when PORT is invalid (0.1214ms)
  âœ” fails when NODE_ENV is invalid (0.0941ms)
  âœ” fails when timeouts are not positive integers (0.1307ms)
âœ” Environment Configuration Validation (loadEnv) (2.482ms)
â–¶ URI Masking Utility (sanitizeMongoUri)
  âœ” masks user credentials in MongoDB connection string (0.166ms)
  âœ” leaves URI without credentials unmasked (0.1111ms)
  âœ” returns empty string for null or non-string input (0.0758ms)
âœ” URI Masking Utility (sanitizeMongoUri) (0.4942ms)
{"level":30,"time":"2026-12-02T01:43:20.509Z","service":"auth-service","name":"auth-service","event":"db_connecting","attempt":1,"targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","timeoutMs":100,"msg":"Initiating MongoDB connection (attempt 1)"}
{"level":40,"time":"2026-12-02T01:43:20.630Z","service":"auth-service","name":"auth-service","event":"db_disconnected","msg":"MongoDB connection lost"}
â–¶ MongoDB Connection Retry Logic
  âœ” schedules retry and reports not ready when initial connection is unreachable (121.9988ms)
{"level":40,"time":"2026-12-02T01:43:20.630Z","service":"auth-service","name":"auth-service","event":"db_connection_attempt_failed","attempt":1,"errName":"MongooseServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","msg":"MongoDB connection attempt 1 failed"}
{"level":30,"time":"2026-12-02T01:43:20.630Z","service":"auth-service","name":"auth-service","event":"db_retry_scheduled","nextAttempt":2,"retryIntervalMs":200,"msg":"Scheduling next MongoDB connection attempt in 200ms"}
{"level":30,"time":"2026-12-02T01:43:20.631Z","service":"auth-service","name":"auth-service","event":"db_connecting","attempt":1,"targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","timeoutMs":100,"msg":"Initiating MongoDB connection (attempt 1)"}
{"level":50,"time":"2026-12-02T01:43:20.632Z","service":"auth-service","name":"auth-service","event":"db_error","errName":"MongoServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","msg":"MongoDB connection error occurred"}
{"level":40,"time":"2026-12-02T01:43:20.737Z","service":"auth-service","name":"auth-service","event":"db_disconnected","msg":"MongoDB connection lost"}
  âœ” stops retries and clears timer when stopDbConnectionRetries is called (106.3196ms)
  âœ” prevents new connection attempts once shutdown has begun (0.3435ms)
âœ” MongoDB Connection Retry Logic (229.3609ms)
{"level":40,"time":"2026-12-02T01:43:20.737Z","service":"auth-service","name":"auth-service","event":"db_connection_attempt_failed","attempt":1,"errName":"MongooseServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","msg":"MongoDB connection attempt 1 failed"}
{"level":30,"time":"2026-12-02T01:43:20.737Z","service":"auth-service","name":"auth-service","event":"db_retry_scheduled","nextAttempt":2,"retryIntervalMs":500,"msg":"Scheduling next MongoDB connection attempt in 500ms"}
{"level":50,"time":"2026-12-02T01:43:20.738Z","service":"auth-service","name":"auth-service","event":"db_error","errName":"MongoServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","msg":"MongoDB connection error occurred"}
â„¹ tests 16
â„¹ suites 4
â„¹ pass 16
â„¹ fail 0
â„¹ cancelled 0
â„¹ skipped 0
â„¹ todo 0
â„¹ duration_ms 764.8991
â–¶ Transaction Target Validation (resolveAndValidateTarget)
  âœ” requires an explicitly configured MONGO_HOST_PORT and rejects missing or empty values (1.3742ms)
  âœ” rejects invalid or non-integer MONGO_HOST_PORT values (0.2943ms)
  âœ” constructs safe loopback target with configured port and exact test database (0.1498ms)
  âœ” completely ignores application MONGODB_URI (0.0869ms)
  âœ” accepts valid TRANSACTION_VERIFY_MONGODB_URI matching loopback, port, and exact database (0.1682ms)
  âœ” rejects TRANSACTION_VERIFY_MONGODB_URI targeting non-loopback hosts or remote IPs (0.1601ms)
  âœ” rejects TRANSACTION_VERIFY_MONGODB_URI when port conflicts with MONGO_HOST_PORT (0.1235ms)
  âœ” rejects TRANSACTION_VERIFY_MONGODB_URI when database is not exactly labmesh_tx_verify (0.1331ms)
  âœ” rejects malformed or invalid protocol URIs (0.1197ms)
âœ” Transaction Target Validation (resolveAndValidateTarget) (3.3932ms)
â„¹ tests 9
â„¹ suites 1
â„¹ pass 9
â„¹ fail 0
â„¹ cancelled 0
â„¹ skipped 0
â„¹ todo 0
â„¹ duration_ms 65.2407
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
warning: in the working copy of 'README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'api-gateway/README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'compose.yaml', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'docs/PROJECT_PHASES.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'infra/kafka/README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'infra/rabbitmq/README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'infra/redis/README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'scripts/mongodb/verify-fresh-compose.ps1', LF will be replaced by CRLF the next time Git touches it
exit=0
```

`git status --short --untracked-files=all`

```text
 M .env.example
 M README.md
 D compose.auth.yaml
 D compose.gateway.yaml
 D compose.kafka.yaml
 D compose.rabbitmq.yaml
 D compose.redis.yaml
 M compose.yaml
 M docs/PROJECT_PHASES.md
 M infra/kafka/README.md
 M infra/rabbitmq/README.md
 M infra/redis/README.md
 M scripts/mongodb/verify-fresh-compose.ps1
 M services/audit-service/.env.example
 M services/job-service/.env.example
 M services/notification-service/.env.example
 M services/request-service/.env.example
 M services/resource-service/.env.example
 M services/scheduler-service/.env.example
 M workers/execution-worker/.env.example
?? docs/phase-reports/phase-8-report.md
?? services/auth-service/.env.example
exit=0
```
