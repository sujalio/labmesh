# Phase 5 Redis Foundation Verification Report

**Verdict: PASS** — Redis foundation checks completed on 2 December 2026 (client local date). Redis runs with authentication, loopback-only host publishing, AOF persistence, and the required memory policy. No application code connects to Redis. MongoDB, Auth Service, and API Gateway retained their original container IDs and start times.

## Files

Created:

- `compose.redis.yaml`
- `infra/redis/redis.conf`
- `infra/redis/README.md`
- `docs/phase-reports/phase-5-report.md`

Modified:

- `.env.example`
- `README.md`
- `docs/PROJECT_PHASES.md`
- `.env` (local and ignored; added `REDIS_HOST_PORT` and a generated `REDIS_PASSWORD`; values are intentionally omitted)

## Exact Redis Configuration

`infra/redis/redis.conf`:

```conf
bind 0.0.0.0
port 6379
protected-mode yes

dir /data
appendonly yes
appendfsync everysec

maxmemory 256mb
maxmemory-policy noeviction

tcp-keepalive 300
timeout 0
loglevel notice
```

`compose.redis.yaml`:

```yaml
# Phase 5 Redis foundation overlay.
# Start with the authenticated LabMesh stack:
#   docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml up -d

services:
  redis:
    image: redis:7.4.2-alpine
    environment:
      REDIS_PASSWORD: '${REDIS_PASSWORD:?REDIS_PASSWORD must be set}'
    command:
      [
        'sh',
        '-c',
        'exec redis-server /usr/local/etc/redis/redis.conf --requirepass "$$REDIS_PASSWORD"',
      ]
    ports:
      - '127.0.0.1:${REDIS_HOST_PORT:-6379}:6379'
    volumes:
      - ./infra/redis/redis.conf:/usr/local/etc/redis/redis.conf:ro
      - redis_data:/data
    healthcheck:
      test: ['CMD-SHELL', 'REDISCLI_AUTH="$$REDIS_PASSWORD" redis-cli ping | grep -q PONG']
      interval: 5s
      timeout: 3s
      retries: 5
      start_period: 5s
    restart: unless-stopped

volumes:
  redis_data:
```

## Live Verification

All live-service Docker commands used `compose.yaml`, `compose.auth.yaml`, `compose.gateway.yaml`, and `compose.redis.yaml`. The empty-password check was a config-only invocation of `compose.redis.yaml` with the shell password empty and Compose `.env` loading disabled; it did not access or change a running service. No secrets or credential values were printed.

Redis was started using:

```text
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml up -d --no-deps redis
exit code: 0
```

### 1. Combined Compose configuration

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml config --quiet`

```text
(no output)
exit code: 0
```

### 2. Empty-password fail-fast check

PowerShell command (shell `REDIS_PASSWORD` explicitly empty and Compose `.env` loading disabled):

```powershell
$env:REDIS_PASSWORD=''; $env:COMPOSE_DISABLE_ENV_FILE='1'; docker compose -f compose.redis.yaml config --quiet
```

```text
error while interpolating services.redis.environment.REDIS_PASSWORD: required variable REDIS_PASSWORD is missing a value: REDIS_PASSWORD must be set
empty_password_config_exit=1
```

This was a config-only check; the live Redis container was not stopped or changed.

### 3. Live Compose status and protected-service continuity

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml ps`

```text
NAME                     IMAGE                  COMMAND                  SERVICE        CREATED          STATUS                    PORTS
labmesh-api-gateway-1    labmesh-api-gateway    "/docker-entrypoint.…"   api-gateway    39 minutes ago   Up 39 minutes (healthy)   127.0.0.1:8080->8080/tcp
labmesh-auth-service-1   labmesh-auth-service   "docker-entrypoint.s…"   auth-service   39 minutes ago   Up 39 minutes             3000/tcp
labmesh-mongodb-1        mongo:7.0.14           "docker-entrypoint.…"   mongodb        39 minutes ago   Up 39 minutes (healthy)   127.0.0.1:27018->27017/tcp
labmesh-redis-1          redis:7.4.2-alpine     "docker-entrypoint.…"   redis          3 minutes ago    Up 3 minutes (healthy)    127.0.0.1:6379->6379/tcp
```

Post-start inspection matched the pre-start IDs and `StartedAt` timestamps for each protected service:

```text
/labmesh-mongodb-1 dab779d5b6773c578730e793153ae671b91ef6a92bd281111aff644a18e86e60 2026-12-01T21:31:51.779246619Z running
/labmesh-auth-service-1 65db84544bffc3a95944b013c719a9ca387ae8637791a1ea22c13aaba5e48d20 2026-12-01T21:31:56.152374507Z running
/labmesh-api-gateway-1 c3e4dca12a68f7afacf28430d8474eff8ee67b10a95b1ef262b098df9e8846c6 2026-12-01T21:31:51.58818598Z running
```

The `labmesh_mongodb_data` volume was not accessed or modified. Only `labmesh_redis_data` was created for this foundation; its inspected volume name was `labmesh_redis_data`.

### 4. Redis version

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml exec -T redis redis-server --version`

```text
Redis server v=7.4.2 sha=00000000:0 malloc=jemalloc-5.3.0 bits=64 build=9d14eaf5f599583e
exit code: 0
```

### 5. Unauthenticated access rejection

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml exec -T redis redis-cli ping`

```text
NOAUTH Authentication required.
```

Redis returned the expected NOAUTH protocol error. `redis-cli` displayed that response and exited 0.

### 6. Authenticated ping

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli ping'`

```text
PONG
exit code: 0
```

### 7. Active Redis configuration

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli CONFIG GET appendonly appendfsync maxmemory maxmemory-policy protected-mode'`

Authenticated `CONFIG GET appendonly appendfsync maxmemory maxmemory-policy protected-mode` returned:

```text
maxmemory-policy
noeviction
maxmemory
268435456
appendfsync
everysec
appendonly
yes
protected-mode
yes
```

### 8. Persistence files on the mounted data volume

`docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml exec -T redis ls -la /data` returned:

```text
total 12
drwxr-xr-x    3 redis    redis         4096 Dec  1 22:07 .
drwxr-xr-x    1 root     root          4096 Dec  1 22:07 ..
drwx------    2 root     root          4096 Dec  1 22:07 appendonlydir
```

The AOF directory contained:

`docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml exec -T redis ls -la /data/appendonlydir`

```text
total 16
drwx------    2 root     root          4096 Dec  1 22:07 .
drwxr-xr-x    3 redis    redis         4096 Dec  1 22:07 ..
-rw-------    1 root     root            88 Dec  1 22:07 appendonly.aof.1.base.rdb
-rw-------    1 root     root             0 Dec  1 22:07 appendonly.aof.1.incr.aof
-rw-------    1 root     root            88 Dec  1 22:07 appendonly.aof.manifest
```

Redis startup logs confirmed the AOF base and incremental files were created and the server became ready on TCP port 6379. No syntax or startup error appeared.

### 9. Internal network reachability

Command: `docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml exec -T api-gateway sh -c 'nc -zv redis 6379'`

```text
redis (172.19.0.5:6379) open
exit code: 0
```

### 10. Application scope scan

The `rg -l -i 'redis|ioredis|createClient' package.json services workers api-gateway` scan found no Redis client/dependency references in the application directories.

```text
No Redis client/dependency references found in application directories.
exit code: 0
```

### 11. Non-regression and repository checks

Gateway health, `curl.exe -sS -i --max-time 5 http://127.0.0.1:8080/health`:

```text
HTTP/1.1 200 OK
Server: nginx
Date: Tue, 01 Dec 2026 22:10:44 GMT
Content-Type: application/json
Content-Length: 39
Connection: keep-alive
X-Request-ID: 567c7dc32de81086df07d4c4b51e11a8

{"status":"ok","service":"api-gateway"}
```

Auth readiness, `curl.exe -sS -i --max-time 5 http://127.0.0.1:8080/api/v1/auth/health/ready`:

```text
HTTP/1.1 200 OK
Server: nginx
Date: Tue, 01 Dec 2026 22:10:44 GMT
Content-Type: application/json; charset=utf-8
Content-Length: 102
Connection: keep-alive
ETag: W/"66-N1eq4fuROmt9jMNOQ6j94UHrq/U"
X-Request-ID: c088f5b0fb875daaf26b7848a95852b6

{"status":"ok","service":"auth-service","database":"connected","timestamp":"2026-12-01T22:10:44.230Z"}
```

Repository checks:

`npm.cmd test` (verbatim sanitized output):

```text
> labmesh@0.1.0 test
> npm run test --workspace=@labmesh/auth-service && node --test test/**/*.test.js


> @labmesh/auth-service@0.1.0 test
> node --test test/**/*.test.js

▶ Auth Service Shell HTTP API Tests
  ✔ GET /health/live returns HTTP 200 and process status without database query (15.675ms)
  ✔ GET /health/ready returns HTTP 200 when database readiness check succeeds (Stubbed Checker) (3.9013ms)
  ✔ GET /health/ready returns HTTP 503 when database is unavailable (Stubbed Checker) (3.0413ms)
  ✔ Unknown route returns consistent HTTP 404 JSON error response (2.7699ms)
✔ Auth Service Shell HTTP API Tests (26.1192ms)
▶ Environment Configuration Validation (loadEnv)
  ✔ loads valid configuration with defaults (1.1388ms)
  ✔ parses custom valid values (0.1075ms)
  ✔ fails when MONGODB_URI is missing or empty (0.3059ms)
  ✔ fails when PORT is invalid (0.1486ms)
  ✔ fails when NODE_ENV is invalid (0.0783ms)
  ✔ fails when timeouts are not positive integers (0.1237ms)
✔ Environment Configuration Validation (loadEnv) (2.5918ms)
▶ URI Masking Utility (sanitizeMongoUri)
  ✔ masks user credentials in MongoDB connection string (0.1592ms)
  ✔ leaves URI without credentials unmasked (0.17ms)
  ✔ returns empty string for null or non-string input (0.0802ms)
✔ URI Masking Utility (sanitizeMongoUri) (0.5811ms)
{"level":30,"time":"2026-12-01T22:19:12.398Z","service":"auth-service","name":"auth-service","event":"db_connecting","attempt":1,"targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","timeoutMs":100,"msg":"Initiating MongoDB connection (attempt 1)"}
{"level":40,"time":"2026-12-01T22:19:12.522Z","service":"auth-service","name":"auth-service","event":"db_disconnected","msg":"MongoDB connection lost"}
▶ MongoDB Connection Retry Logic
  ✔ schedules retry and reports not ready when initial connection is unreachable (124.7167ms)
{"level":40,"time":"2026-12-01T22:19:12.522Z","service":"auth-service","name":"auth-service","event":"db_connection_attempt_failed","attempt":1,"errName":"MongooseServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","msg":"MongoDB connection attempt 1 failed"}
{"level":30,"time":"2026-12-01T22:19:12.522Z","service":"auth-service","name":"auth-service","event":"db_retry_scheduled","nextAttempt":2,"retryIntervalMs":200,"msg":"Scheduling next MongoDB connection attempt in 200ms"}
{"level":30,"time":"2026-12-01T22:19:12.523Z","service":"auth-service","name":"auth-service","event":"db_connecting","attempt":1,"targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","timeoutMs":100,"msg":"Initiating MongoDB connection (attempt 1)"}
{"level":50,"time":"2026-12-01T22:19:12.524Z","service":"auth-service","name":"auth-service","event":"db_error","errName":"MongoServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","msg":"MongoDB connection error occurred"}
{"level":40,"time":"2026-12-01T22:19:12.631Z","service":"auth-service","name":"auth-service","event":"db_disconnected","msg":"MongoDB connection lost"}
  ✔ stops retries and clears timer when stopDbConnectionRetries is called (108.2307ms)
  ✔ prevents new connection attempts once shutdown has begun (0.415ms)
✔ MongoDB Connection Retry Logic (234.0308ms)
{"level":40,"time":"2026-12-01T22:19:12.631Z","service":"auth-service","name":"auth-service","event":"db_connection_attempt_failed","attempt":1,"errName":"MongooseServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","targetUri":"mongodb://127.0.0.1:27099/retry_test?directConnection=true","msg":"MongoDB connection attempt 1 failed"}
{"level":30,"time":"2026-12-01T22:19:12.631Z","service":"auth-service","name":"auth-service","event":"db_retry_scheduled","nextAttempt":2,"retryIntervalMs":500,"msg":"Scheduling next MongoDB connection attempt in 500ms"}
{"level":50,"time":"2026-12-01T22:19:12.632Z","service":"auth-service","name":"auth-service","event":"db_error","errName":"MongoServerSelectionError","errMsg":"connect ECONNREFUSED 127.0.0.1:27099","msg":"MongoDB connection error occurred"}
ℹ tests 16
ℹ suites 4
ℹ pass 16
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 754.4445
▶ Transaction Target Validation (resolveAndValidateTarget)
  ✔ requires an explicitly configured MONGO_HOST_PORT and rejects missing or empty values (1.2493ms)
  ✔ rejects invalid or non-integer MONGO_HOST_PORT values (0.1756ms)
  ✔ constructs safe loopback target with configured port and exact test database (0.1182ms)
  ✔ completely ignores application MONGODB_URI (0.0749ms)
  ✔ accepts valid TRANSACTION_VERIFY_MONGODB_URI matching loopback, port, and exact database (0.1535ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI targeting non-loopback hosts or remote IPs (0.1563ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI when port conflicts with MONGO_HOST_PORT (0.1162ms)
  ✔ rejects TRANSACTION_VERIFY_MONGODB_URI when database is not exactly labmesh_tx_verify (0.1321ms)
  ✔ rejects malformed or invalid protocol URIs (0.1517ms)
✔ Transaction Target Validation (resolveAndValidateTarget) (3.0513ms)
ℹ tests 9
ℹ suites 1
ℹ pass 9
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 62.7202
exit code: 0
```

`npm.cmd run lint`:

```text
> labmesh@0.1.0 lint
> eslint .
exit code: 0
```

`npm.cmd run format:check`:

```text
> labmesh@0.1.0 format:check
> prettier --check "**/*.{js,mjs,json,md,yml,yaml}"

Checking formatting...
All matched files use Prettier code style!
exit code: 0
```

`git diff --check`:

```text
warning: in the working copy of '.env.example', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'docs/PROJECT_PHASES.md', LF will be replaced by CRLF the next time Git touches it
git diff --check exit=0
```

`git status --short --untracked-files=all`:

```text
 M .env.example
 M README.md
 M docs/PROJECT_PHASES.md
?? compose.redis.yaml
?? docs/phase-reports/phase-5-report.md
?? infra/redis/README.md
?? infra/redis/redis.conf
```

The ignored local `.env` is intentionally absent from Git status. `git check-ignore -v .env` returned `.gitignore:5:.env	.env`; `git diff --cached --quiet` returned exit 0, confirming nothing is staged. There were no commits or pushes. Phase 6 (Kafka) was not started.

## Safety Confirmation

`mongodb`, `auth-service`, and `api-gateway` retained the same container IDs and start times from before the Redis start. The `labmesh_mongodb_data` volume was not touched. No secrets were printed, included in tracked configuration, or staged. No commit, push, or Phase 6 work occurred.
