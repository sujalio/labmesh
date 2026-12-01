# Phase 4 Finalization and Live Verification Report

> **Verdict:** PASS — Phase 4 technical checks passed 12/12; post-restart MongoDB authentication and replica-set sanity checks passed 9/9.
> **Date:** 2026-12-02
> **Target:** Phase 4 NGINX API Gateway

## Implemented state

- Seven `/api/v1/*` contracts are configured, including `/api/v1/scheduling/`; bare prefixes return 308 to the slash form and the prefix is forwarded in `X-Forwarded-Prefix`.
- `nginx:1.27.5-alpine` uses seven OSS dynamic upstream groups (`zone`, `resolve`, `keepalive`) with Docker DNS `127.0.0.11 valid=10s`.
- Auth Service is internal-only (`expose: ['3000']`). NGINX is loopback-published on host port 8080 by default. MongoDB retains its loopback port mapping and existing named volume.
- Request IDs are generated when absent, preserve caller IDs, appear in proxy and response headers, and are written to gateway access logs.
- Gateway-generated 502, 503, and 504 responses have distinct JSON handlers. `proxy_intercept_errors off` preserves downstream application statuses. WebSocket headers and 60-second timeouts are only on the Notification route.
- Documentation describes the DNS refresh lag (up to 10 seconds), passive-only OSS upstream health detection, multi-address Docker service discovery, and the future TLS extension point. TLS is not active.

## Live verification

All Compose commands used `compose.yaml`, `compose.auth.yaml`, and `compose.gateway.yaml`. The NGINX image built successfully; its Dockerfile `RUN nginx -t` passed. Compose `config --quiet` exited 0. The current `ps` result showed the gateway healthy on `127.0.0.1:8080->8080/tcp`, Auth Service running with `3000/tcp` only, and MongoDB healthy on `127.0.0.1:27018->27017/tcp`.

The Auth host-port negative probe failed to connect (curl exit 7). Gateway `/health` returned 200 JSON with a generated `X-Request-ID`. Auth live and ready returned 200; caller IDs `phase4-verify-001` and `phase4-verify-002` were returned exactly, and readiness reported `database: connected`. `/api/v1/scheduling` returned 308 to `/api/v1/scheduling/`. Both invalid prefixes returned 404 JSON and request IDs. Requests and scheduling downstreams, absent from Compose/DNS, returned 502 JSON and request IDs. A 40-request burst produced 429 responses with a JSON rate-limit body; `/health` then returned 200.

`nginx -v` returned `nginx/1.27.5`; `nginx -t` reported syntax OK and successful configuration test. Gateway logs showed a clean entrypoint and no crash loop or syntax error. They also contained DNS resolution errors for service names with no running containers (including one initial Auth lookup during startup). These are expected for absent downstreams; NGINX stayed healthy and returned the tested structured 502 responses.

### Exact outputs captured

Compose configuration validation:

```text
exit_code=0
```

`docker compose ... ps`:

```text
NAME                     IMAGE                  COMMAND                  SERVICE        CREATED          STATUS                    PORTS
labmesh-api-gateway-1    labmesh-api-gateway    "/docker-entrypoint.…"   api-gateway    28 seconds ago   Up 26 seconds (healthy)   127.0.0.1:8080->8080/tcp
labmesh-auth-service-1   labmesh-auth-service   "docker-entrypoint.s…"   auth-service   27 seconds ago   Up 21 seconds             3000/tcp
labmesh-mongodb-1        mongo:7.0.14            "docker-entrypoint.…"   mongodb        28 seconds ago   Up 26 seconds (healthy)   127.0.0.1:27018->27017/tcp
```

Direct Auth Service host port probe:

```text
curl: (7) Failed to connect to 127.0.0.1:3000 after 0 ms: Could not connect to server
curl_exit=7
```

NGINX version and syntax:

```text
nginx version: nginx/1.27.5
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

`docker compose ... logs --tail=30 api-gateway` (full output):

```text
api-gateway-1  | /docker-entrypoint.sh: /docker-entrypoint.d/ is not empty, will attempt to perform configuration
api-gateway-1  | /docker-entrypoint.sh: Looking for shell scripts in /docker-entrypoint.d/
api-gateway-1  | /docker-entrypoint.sh: Launching /docker-entrypoint.d/10-listen-on-ipv6-by-default.sh
api-gateway-1  | 10-listen-on-ipv6-by-default.sh: info: /etc/nginx/conf.d/default.conf is not a file or does not exist
api-gateway-1  | /docker-entrypoint.sh: Sourcing /docker-entrypoint.d/15-local-resolvers.envsh
api-gateway-1  | /docker-entrypoint.sh: Launching /docker-entrypoint.d/20-envsubst-on-templates.sh
api-gateway-1  | /docker-entrypoint.sh: Launching /docker-entrypoint.d/30-tune-worker-processes.sh
api-gateway-1  | /docker-entrypoint.sh: Configuration complete; ready for start up
api-gateway-1  | 2026/12/01 21:31:55 [error] 20#20: scheduler-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:31:55 [error] 20#20: auth-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:31:55 [error] 20#20: request-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:31:55 [error] 20#20: resource-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:31:55 [error] 20#20: audit-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:31:55 [error] 20#20: job-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:31:55 [error] 20#20: notification-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:32:29 [error] 20#20: job-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:32:29 [error] 20#20: notification-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:32:29 [error] 20#20: scheduler-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:32:29 [error] 20#20: audit-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:32:29 [error] 20#20: request-service could not be resolved (2: Server failure)
api-gateway-1  | 2026/12/01 21:32:29 [error] 20#20: resource-service could not be resolved (2: Server failure)
```

Gateway health and Auth responses (headers and bodies):

```http
HTTP/1.1 200 OK
Server: nginx
Date: Tue, 01 Dec 2026 21:32:53 GMT
Content-Type: application/json
Content-Length: 39
Connection: keep-alive
X-Request-ID: 4dbb8516b4f2cf0fbfb79e65ea51ec8d

{"status":"ok","service":"api-gateway"}
```

```http
HTTP/1.1 200 OK
Server: nginx
Date: Tue, 01 Dec 2026 21:32:53 GMT
Content-Type: application/json; charset=utf-8
Content-Length: 98
Connection: keep-alive
ETag: W/"62-5HUKj1yn6RCg/3YEe8AMQe6UWtk"
X-Request-ID: phase4-verify-001

{"status":"ok","service":"auth-service","timestamp":"2026-12-01T21:32:53.248Z","uptimeSeconds":56}
```

```http
HTTP/1.1 200 OK
Server: nginx
Date: Tue, 01 Dec 2026 21:32:53 GMT
Content-Type: application/json; charset=utf-8
Content-Length: 102
Connection: keep-alive
ETag: W/"66-tGbWXZuvoUbjsDewZLXxXSd39Fo"
X-Request-ID: phase4-verify-002

{"status":"ok","service":"auth-service","database":"connected","timestamp":"2026-12-01T21:32:53.281Z"}
```

Bare scheduling prefix response:

```http
HTTP/1.1 308 Permanent Redirect
Server: nginx
Date: Tue, 01 Dec 2026 21:32:53 GMT
Content-Type: text/html
Content-Length: 164
Location: http://127.0.0.1:8080/api/v1/scheduling/
Connection: keep-alive
X-Request-ID: 9ada15cec7b651dacaee5ed59bdb15cc

<html>
<head><title>308 Permanent Redirect</title></head>
<body>
<center><h1>308 Permanent Redirect</h1></center>
<hr><center>nginx</center>
</body>
</html>
```

`/api/auth/health/ready`:

```http
HTTP/1.1 404 Not Found
Server: nginx
Date: Tue, 01 Dec 2026 21:32:53 GMT
Content-Type: application/json
Content-Length: 73
Connection: keep-alive
X-Request-ID: 2bdc976d0ce1bebd47d9feb09728b1c1

{"error":{"code":"NOT_FOUND","message":"Route not found on API gateway"}}
```

`/api/v1/scheduler/health/live`:

```http
HTTP/1.1 404 Not Found
Server: nginx
Date: Tue, 01 Dec 2026 21:32:53 GMT
Content-Type: application/json
Content-Length: 73
Connection: keep-alive
X-Request-ID: 3d59013bc33e2d93ff24e56a532e261d

{"error":{"code":"NOT_FOUND","message":"Route not found on API gateway"}}
```

`/api/v1/requests/health/live`:

```http
HTTP/1.1 502 Bad Gateway
Server: nginx
Date: Tue, 01 Dec 2026 21:32:53 GMT
Content-Type: application/json
Content-Length: 73
Connection: keep-alive
X-Request-ID: 1a17d3c9929655a522be5aee0e4bd776

{"error":{"code":"BAD_GATEWAY","message":"Upstream service unavailable"}}
```

`/api/v1/scheduling/health/live`:

```http
HTTP/1.1 502 Bad Gateway
Server: nginx
Date: Tue, 01 Dec 2026 21:32:53 GMT
Content-Type: application/json
Content-Length: 73
Connection: keep-alive
X-Request-ID: 565cdea9faee70e5dce84affe2dc295a

{"error":{"code":"BAD_GATEWAY","message":"Upstream service unavailable"}}
```

Rate-limit response and exempt health probe:

The 40-request concurrent burst returned this status sequence:

```text
statuses=200,200,200,200,200,200,200,200,200,200,200,200,200,200,200,200,200,200,200,200,200,429,429,429,429,429,429,429,429,429,429,429,429,429,429,429,429,429,429
429_status=429
429_body={"error":{"code":"RATE_LIMIT_EXCEEDED","message":"Too many requests"}}
```

```http
HTTP/1.1 429 Too Many Requests
Server: nginx
Date: Tue, 01 Dec 2026 21:38:20 GMT
Content-Type: application/json
Content-Length: 70
Connection: keep-alive
X-Request-ID: 12c488f5500ee8e7c9fafbccfa1f8cf7

{"error":{"code":"RATE_LIMIT_EXCEEDED","message":"Too many requests"}}
```

```http
HTTP/1.1 200 OK
Server: nginx
Date: Tue, 01 Dec 2026 21:39:00 GMT
Content-Type: application/json
Content-Length: 39
Connection: keep-alive
X-Request-ID: f617cc5148a3d7f06e617041a515fcd6

{"status":"ok","service":"api-gateway"}
```

## Repository checks

- `npm.cmd test`: exit 0; 16 Auth Service tests and 9 transaction-target validation tests passed.
- `npm.cmd run lint`: exit 0.
- `npm.cmd run format:check`: exit 0.
- Repository status was reviewed as part of the combined Phase 3B + Phase 4 checkpoint; commit and remote publication state are tracked in Git.

## Post-restart MongoDB sanity and final gate

`node scripts/mongodb/verify-auth.mjs` passed all nine authentication and isolation checks. A read-only `rs.status()` check confirmed `rs0`, one healthy `PRIMARY` at `mongodb:27017`; read-only container inspection confirmed `/data/db` remained mounted from `labmesh_mongodb_data`. No data loss was observed by these post-restart checks. No volume deletion/reset command or direct volume operation was run.

Phase 4 is **ACCEPTED (PASS)**. The 12 Phase 4 technical checks passed: exact NGINX `1.27.5-alpine`, `/api/v1/*` route contracts including `/api/v1/scheduling/`, dynamic upstream blocks with Docker DNS `resolve`, request ID propagation, distinct JSON 502/503/504 handlers, rate limiting with `/health` exempt, and Auth Service internal-only on `3000/tcp`, along with the live route, health, error, and rate-limit probes. Repository tests, lint, formatting, and `git diff --check` also exited 0.

Compose recreated `mongodb` and `mongodb-init` as dependencies when targeting `api-gateway` and `auth-service`. For future targeted container recreations, include `--no-deps` after confirming dependencies are already healthy to avoid unnecessary MongoDB restarts. No Phase 5 components were started.
