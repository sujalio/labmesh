# Phase 6 Kafka Foundation Verification Report

**Verdict: PASS.** The pinned Apache Kafka 3.9.2 broker is healthy in single-node KRaft mode. The initializer exited 0 and created exactly four topics. This remediation replaces the earlier 3.9.0 failure. Kafka 3.9.2 contains the fix for [KAFKA-18281](https://issues.apache.org/jira/browse/KAFKA-18281), and the listener bind syntax is `INTERNAL://:9092,CONTROLLER://:9093,EXTERNAL://:9094`.

## Files updated during remediation

- `compose.kafka.yaml`: pinned both services to `apache/kafka:3.9.2` and changed only the listener bind value.
- `infra/kafka/README.md`, `README.md`, `docs/PROJECT_PHASES.md`: recorded the fixed version and verified status.
- `docs/phase-reports/phase-6-report.md`: replaced the failed report with this live evidence.

The Phase 6 initializer remains LF-only; `.env.example` was not changed during remediation. Phase 5 files remain intact and committed. No local `.env` or credential was read or printed.

## Exact configuration contents

`compose.kafka.yaml`:

```yaml
# Phase 6 Kafka foundation overlay.
# Start with the authenticated LabMesh stack:
#   docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml up -d

services:
  kafka:
    image: apache/kafka:3.9.2
    environment:
      CLUSTER_ID: '${KAFKA_CLUSTER_ID:-MkU3OEVBNTcwNTJENDM2Qk}'
      KAFKA_NODE_ID: 1
      KAFKA_PROCESS_ROLES: 'broker,controller'
      KAFKA_CONTROLLER_QUORUM_VOTERS: '1@kafka:9093'
      KAFKA_LISTENERS: 'INTERNAL://:9092,CONTROLLER://:9093,EXTERNAL://:9094'
      KAFKA_ADVERTISED_LISTENERS: 'INTERNAL://kafka:9092,EXTERNAL://127.0.0.1:${KAFKA_HOST_PORT:-9094}'
      KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: 'INTERNAL:PLAINTEXT,CONTROLLER:PLAINTEXT,EXTERNAL:PLAINTEXT'
      KAFKA_INTER_BROKER_LISTENER_NAME: 'INTERNAL'
      KAFKA_CONTROLLER_LISTENER_NAMES: 'CONTROLLER'
      KAFKA_LOG_DIRS: '/var/lib/kafka/data'
      KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: 1
      KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: 1
      KAFKA_TRANSACTION_STATE_LOG_MIN_ISR: 1
      KAFKA_MIN_INSYNC_REPLICAS: 1
      KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS: 0
      KAFKA_AUTO_CREATE_TOPICS_ENABLE: 'false'
    ports:
      - '127.0.0.1:${KAFKA_HOST_PORT:-9094}:9094'
    volumes:
      - kafka_data:/var/lib/kafka/data
    healthcheck:
      test:
        [
          'CMD-SHELL',
          '/opt/kafka/bin/kafka-broker-api-versions.sh --bootstrap-server localhost:9092 >/dev/null 2>&1',
        ]
      interval: 10s
      timeout: 5s
      retries: 12
      start_period: 20s
    restart: unless-stopped

  kafka-init:
    image: apache/kafka:3.9.2
    depends_on:
      kafka:
        condition: service_healthy
    volumes:
      - ./infra/kafka/config/init-topics.sh:/scripts/init-topics.sh:ro
    command: ['sh', '/scripts/init-topics.sh']
    environment:
      KAFKA_BOOTSTRAP_SERVERS: 'kafka:9092'
      KAFKA_DEFAULT_PARTITIONS: '${KAFKA_DEFAULT_PARTITIONS:-3}'
      KAFKA_DEFAULT_REPLICATION_FACTOR: '1'
    restart: 'no'

volumes:
  kafka_data:
```

`infra/kafka/config/init-topics.sh`:

```sh
#!/bin/sh
set -eu

kafka_topics() {
  /opt/kafka/bin/kafka-topics.sh \
    --bootstrap-server "${KAFKA_BOOTSTRAP_SERVERS:-kafka:9092}" \
    "$@"
}

for topic in request-events resource-events job-events user-events; do
  kafka_topics \
    --create --if-not-exists \
    --topic "$topic" \
    --partitions "${KAFKA_DEFAULT_PARTITIONS:-3}" \
    --replication-factor "${KAFKA_DEFAULT_REPLICATION_FACTOR:-1}"
done

kafka_topics --list
```

## Verification checks

### 1. Combined Compose syntax

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml config --quiet`

```text
exit_code=0
```

### 2. Compose status and protected container continuity

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml ps -a`

```text
NAME                     IMAGE                  COMMAND                  SERVICE        CREATED         STATUS                     PORTS
labmesh-api-gateway-1    labmesh-api-gateway    "/docker-entrypoint.…"   api-gateway    3 hours ago     Up 3 hours (healthy)       127.0.0.1:8080->8080/tcp
labmesh-auth-service-1   labmesh-auth-service   "docker-entrypoint.s…"   auth-service   3 hours ago     Up 3 hours                 3000/tcp
labmesh-kafka-1          apache/kafka:3.9.2     "/__cacert_entrypoin…"   kafka          3 minutes ago   Up 3 minutes (healthy)     127.0.0.1:9094->9094/tcp
labmesh-kafka-init-1     apache/kafka:3.9.2     "/__cacert_entrypoin…"   kafka-init     2 minutes ago   Exited (0) 2 minutes ago
labmesh-mongodb-1        mongo:7.0.14           "docker-entrypoint.s…"   mongodb        3 hours ago     Up 3 hours (healthy)       127.0.0.1:27018->27017/tcp
labmesh-mongodb-init-1   mongo:7.0.14           "docker-entrypoint.s…"   mongodb-init   3 hours ago     Exited (0) 3 hours ago
labmesh-redis-1          redis:7.4.2-alpine     "docker-entrypoint.s…"   redis          3 hours ago     Up 3 hours (healthy)       127.0.0.1:6379->6379/tcp
```

The protected container IDs and StartedAt values below match the pre-start baseline exactly:

```text
/labmesh-mongodb-1 dab779d5b6773c578730e793153ae671b91ef6a92bd281111aff644a18e86e60 2026-12-01T21:31:51.779246619Z running
/labmesh-auth-service-1 65db84544bffc3a95944b013c719a9ca387ae8637791a1ea22c13aaba5e48d20 2026-12-01T21:31:56.152374507Z running
/labmesh-api-gateway-1 c3e4dca12a68f7afacf28430d8474eff8ee67b10a95b1ef262b098df9e8846c6 2026-12-01T21:31:51.58818598Z running
/labmesh-redis-1 e97b531f8f0aff896b2a8c3d10a6da044a708e970fb5abcff8d22ae803713c77 2026-12-01T22:07:40.466347025Z running
```

The initializer state check returned `exited 0`.

### 3. Exact Kafka version

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml exec -T kafka /opt/kafka/bin/kafka-topics.sh --version`

```text
3.9.2
```

### 4. Broker and KRaft quorum; initializer logs

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml exec -T kafka /opt/kafka/bin/kafka-metadata-quorum.sh --bootstrap-server localhost:9092 describe --status`

```text
ClusterId:              MkU3OEVBNTcwNTJENDM2Qk
LeaderId:               1
LeaderEpoch:            1
HighWatermark:          384
MaxFollowerLag:         0
MaxFollowerLagTimeMs:   0
CurrentVoters:          [{"id": 1, "directoryId": null, "endpoints": ["CONTROLLER://kafka:9093"]}]
CurrentObservers:       []
```

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml logs kafka-init`

```text
kafka-init-1  | Created topic request-events.
kafka-init-1  | Created topic resource-events.
kafka-init-1  | Created topic job-events.
kafka-init-1  | Created topic user-events.
kafka-init-1  | job-events
kafka-init-1  | request-events
kafka-init-1  | resource-events
kafka-init-1  | user-events
```

### 5. Topic list

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list`

```text
job-events
request-events
resource-events
user-events
```

### 6. Topic details

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --describe`

```text
Topic: resource-events	TopicId: VMHQ1XCQT7-0zlVzdFX70Q	PartitionCount: 3	ReplicationFactor: 1	Configs: min.insync.replicas=1
	Topic: resource-events	Partition: 0	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
	Topic: resource-events	Partition: 1	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
	Topic: resource-events	Partition: 2	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
Topic: job-events	TopicId: nCxDbAOQTPW4E6UmIIFzoA	PartitionCount: 3	ReplicationFactor: 1	Configs: min.insync.replicas=1
	Topic: job-events	Partition: 0	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
	Topic: job-events	Partition: 1	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
	Topic: job-events	Partition: 2	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
Topic: request-events	TopicId: Mf7LOd7cRqGJuOgNzaxzwA	PartitionCount: 3	ReplicationFactor: 1	Configs: min.insync.replicas=1
	Topic: request-events	Partition: 0	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
	Topic: request-events	Partition: 1	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
	Topic: request-events	Partition: 2	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
Topic: user-events	TopicId: Z1nXy-eAQpS02mGnbwp-JA	PartitionCount: 3	ReplicationFactor: 1	Configs: min.insync.replicas=1
	Topic: user-events	Partition: 0	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
	Topic: user-events	Partition: 1	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
	Topic: user-events	Partition: 2	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr:
```

### 7. Auto creation disabled and initializer idempotency

The active broker configuration returned:

```text
  auto.create.topics.enable=false sensitive=false synonyms={STATIC_BROKER_CONFIG:auto.create.topics.enable=false, DEFAULT_CONFIG:auto.create.topics.enable=true}
```

The required `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml run --rm --no-deps kafka-init` returned:

```text
 Container labmesh-kafka-init-run-0bcb400895af Creating
 Container labmesh-kafka-init-run-0bcb400895af Created
job-events
request-events
resource-events
user-events
idempotent_run_exit=0
```

The topic list after the rerun remained:

```text
job-events
request-events
resource-events
user-events
```

### 8. Kafka persistence

The Kafka data mount returned:

```text
labmesh_kafka_data /var/lib/kafka/data
```

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml exec -T kafka sh -c 'ls -la /var/lib/kafka/data; if [ -e /tmp/kraft-combined-logs ]; then echo tmp_kraft_path_exists; else echo tmp_kraft_path_absent; fi'`

```text
total 80
drwxrwxr-x 15 appuser root    4096 Dec  2 00:58 .
drwxrwxr-x  3 appuser root    4096 Feb  7  2026 ..
-rw-r--r--  1 appuser appuser    0 Dec  2 00:55 .lock
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:55 __cluster_metadata-0
-rw-r--r--  1 appuser appuser  249 Dec  2 00:55 bootstrap.checkpoint
-rw-r--r--  1 appuser appuser    0 Dec  2 00:55 cleaner-offset-checkpoint
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 job-events-0
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 job-events-1
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 job-events-2
-rw-r--r--  1 appuser appuser    4 Dec  2 00:58 log-start-offset-checkpoint
-rw-r--r--  1 appuser appuser  122 Dec  2 00:55 meta.properties
-rw-r--r--  1 appuser appuser  215 Dec  2 00:58 recovery-point-offset-checkpoint
-rw-r--r--  1 appuser appuser  215 Dec  2 00:58 replication-offset-checkpoint
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 request-events-0
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 request-events-1
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 request-events-2
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 resource-events-0
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 resource-events-1
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 resource-events-2
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 user-events-0
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 user-events-1
drwxr-xr-x  2 appuser appuser 4096 Dec  2 00:56 user-events-2
tmp_kraft_path_absent
```

### 9. Internal network reachability

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml exec -T api-gateway sh -c 'nc -zv kafka 9092'`

```text
kafka (172.19.0.6:9092) open
```

### 10. Scope and line endings

The application scan and initializer byte check returned:

```text
no_kafka_client_references
cr_bytes=0
```

No Kafka client dependency or application client code was found in the root package, services, worker, or gateway.

### 11. Non-regression and repository quality

Gateway health:

```text
HTTP/1.1 200 OK
Server: nginx
Date: Wed, 02 Dec 2026 00:58:27 GMT
Content-Type: application/json
Content-Length: 39
Connection: keep-alive
X-Request-ID: bb1b85e0a1de02cfa665dfa4dfcf0064

{"status":"ok","service":"api-gateway"}
```

Auth readiness:

```text
HTTP/1.1 200 OK
Server: nginx
Date: Wed, 02 Dec 2026 00:58:28 GMT
Content-Type: application/json; charset=utf-8
Content-Length: 102
Connection: keep-alive
ETag: W/"66-wLK8nB3WdaI7AT/ns+YiyAQpHWQ"
X-Request-ID: 147ed7081892c744b2f7b63de23a9410

{"status":"ok","service":"auth-service","database":"connected","timestamp":"2026-12-02T00:58:28.016Z"}
```

Authenticated Redis ping (secret omitted):

```text
PONG
```

`npm.cmd test` (exit 0):

```text

> labmesh@0.1.0 test
> npm run test --workspace=@labmesh/auth-service && node --test test/**/*.test.js


> @labmesh/auth-service@0.1.0 test
> node --test test/**/*.test.js

▶ Auth Service Shell HTTP API Tests
  ✔ GET /health/live returns HTTP 200 and process status without database query (37.0588ms)
  ✔ GET /health/ready returns HTTP 200 when database readiness check succeeds (Stubbed Checker) (7.7998ms)
  ✔ GET /health/ready returns HTTP 503 when database is unavailable (Stubbed Checker) (5.6612ms)
  ✔ Unknown route returns consistent HTTP 404 JSON error response (4.6481ms)
✔ Auth Service Shell HTTP API Tests (56.3759ms)
▶ Environment Configuration Validation (loadEnv)
  ✔ loads valid configuration with defaults (2.1417ms)
  ✔ parses custom valid values (0.2411ms)
  ✔ fails when MONGODB_URI is missing or empty (0.5754ms)
  ✔ fails when PORT is invalid (0.2379ms)
  ✔ fails when NODE_ENV is invalid (0.2962ms)
  ✔ fails when timeouts are not positive integers (0.2581ms)
✔ Environment Configuration Validation (loadEnv) (4.8977ms)
▶ URI Masking Utility (sanitizeMongoUri)
  ✔ masks user credentials in MongoDB connection string (0.3388ms)
  ✔ leaves URI without credentials unmasked (0.2342ms)
  ✔ returns empty string for null or non-string input (0.1541ms)
✔ URI Masking Utility (sanitizeMongoUri) (1.0259ms)
{"level":30,"time":"2026-12-02T00:58:30.068Z","service":"auth-service","name":"auth-service","event":"db_connecting","attempt":1,"targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","timeoutMs":100,"msg":"Initiating MongoDB connection (attempt 1)"}
{"level":40,"time":"2026-12-02T00:58:30.201Z","service":"auth-service","name":"auth-service","event":"db_disconnected","msg":"MongoDB connection lost"}
▶ MongoDB Connection Retry Logic
  ✔ schedules retry and reports not ready when initial connection is unreachable (136.0898ms)
{"level":40,"time":"2026-12-02T00:58:30.202Z","service":"auth-service","name":"auth-service","event":"db_connection_attempt_failed","attempt":1,"errName":"MongooseServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","msg":"MongoDB connection attempt 1 failed"}
{"level":30,"time":"2026-12-02T00:58:30.202Z","service":"auth-service","name":"auth-service","event":"db_retry_scheduled","nextAttempt":2,"retryIntervalMs":200,"msg":"Scheduling next MongoDB connection attempt in 200ms"}
{"level":30,"time":"2026-12-02T00:58:30.204Z","service":"auth-service","name":"auth-service","event":"db_connecting","attempt":1,"targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","timeoutMs":100,"msg":"Initiating MongoDB connection (attempt 1)"}
{"level":50,"time":"2026-12-02T00:58:30.207Z","service":"auth-service","name":"auth-service","event":"db_error","errName":"MongoServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","msg":"MongoDB connection error occurred"}
{"level":40,"time":"2026-12-02T00:58:30.308Z","service":"auth-service","name":"auth-service","event":"db_disconnected","msg":"MongoDB connection lost"}
  ✔ stops retries and clears timer when stopDbConnectionRetries is called (105.682ms)
  ✔ prevents new connection attempts once shutdown has begun (0.6599ms)
✔ MongoDB Connection Retry Logic (243.8541ms)
{"level":40,"time":"2026-12-02T00:58:30.309Z","service":"auth-service","name":"auth-service","event":"db_connection_attempt_failed","attempt":1,"errName":"MongooseServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","msg":"MongoDB connection attempt 1 failed"}
{"level":30,"time":"2026-12-02T00:58:30.309Z","service":"auth-service","name":"auth-service","event":"db_retry_scheduled","nextAttempt":2,"retryIntervalMs":500,"msg":"Scheduling next MongoDB connection attempt in 500ms"}
{"level":50,"time":"2026-12-02T00:58:30.310Z","service":"auth-service","name":"auth-service","event":"db_error","errName":"MongoServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","msg":"MongoDB connection error occurred"}
ℹ tests 16
ℹ suites 4
ℹ pass 16
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1757.6061
▶ Transaction Target Validation (resolveAndValidateTarget)
  ✔ requires an explicitly configured MONGO_HOST_PORT and rejects missing or empty values (1.5161ms)
  ✔ rejects invalid or non-integer MONGO_HOST_PORT values (0.2223ms)
  ✔ constructs safe loopback target with configured port and exact test database (0.1312ms)
  ✔ completely ignores application MONGODB_URI (0.0923ms)
  ✔ accepts valid TRANSACTION_VERIFY_MONGODB_URI matching loopback, port, and exact database (0.1785ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI targeting non-loopback hosts or remote IPs (0.1934ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI when port conflicts with MONGO_HOST_PORT (0.1428ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI when database is not exactly labmesh_tx_verify (0.1412ms)
  ✔ rejects malformed or invalid protocol URIs (0.1311ms)
✔ Transaction Target Validation (resolveAndValidateTarget) (3.5342ms)
ℹ tests 9
ℹ suites 1
ℹ pass 9
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 85.7233
```

`npm.cmd run lint` (exit 0):

```text

> labmesh@0.1.0 lint
> eslint .
```

`npm.cmd run format:check` (exit 0):

```text

> labmesh@0.1.0 format:check
> prettier --check "**/*.{js,mjs,json,md,yml,yaml}"

Checking formatting...
All matched files use Prettier code style!
```

`git diff --check` (exit 0):

```text
warning: in the working copy of '.env.example', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'docs/PROJECT_PHASES.md', LF will be replaced by CRLF the next time Git touches it
```

`git status --short --untracked-files=all`:

```text
 M .env.example
 M README.md
 M docs/PROJECT_PHASES.md
?? compose.kafka.yaml
?? docs/phase-reports/phase-6-report.md
?? infra/kafka/README.md
?? infra/kafka/config/init-topics.sh
```

## Safety confirmation

Only Kafka and Kafka init were recreated or run, always with `--no-deps`. MongoDB, MongoDB init, Auth Service, API Gateway, and Redis were not restarted or recreated. Their protected volumes `labmesh_mongodb_data` and `labmesh_redis_data` were not accessed or modified. No local secret file was read or printed. No commit, push, or Phase 7 work occurred.
