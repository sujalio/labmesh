# LabMesh NGINX API Gateway

NGINX `1.27.5-alpine` listens on container port `8080`. The Compose overlay publishes it as the application's only host entry point, defaulting to `127.0.0.1:${API_GATEWAY_HOST_PORT:-8080}`. Set `API_GATEWAY_BIND_HOST=0.0.0.0` in `.env` only when non-loopback access is explicitly desired.

## Routes

The gateway strips each `/api/v1/<segment>/` prefix before proxying and sends the original prefix in `X-Forwarded-Prefix`. For example, `/api/v1/auth/health/ready` reaches Auth Service as `/health/ready`. A bare prefix redirects with `308` to its trailing-slash form.

| Gateway prefix           | Upstream                    | Prefix sent in `X-Forwarded-Prefix` |
| ------------------------ | --------------------------- | ----------------------------------- |
| `/api/v1/auth/`          | `auth-service:3000`         | `/api/v1/auth`                      |
| `/api/v1/requests/`      | `request-service:3001`      | `/api/v1/requests`                  |
| `/api/v1/resources/`     | `resource-service:3002`     | `/api/v1/resources`                 |
| `/api/v1/scheduling/`    | `scheduler-service:3003`    | `/api/v1/scheduling`                |
| `/api/v1/jobs/`          | `job-service:3004`          | `/api/v1/jobs`                      |
| `/api/v1/notifications/` | `notification-service:3005` | `/api/v1/notifications`             |
| `/api/v1/audit/`         | `audit-service:3006`        | `/api/v1/audit`                     |

`GET /health` is a gateway-local JSON liveness check and is excluded from rate limiting. The service paths are rate limited at `10r/s` with `burst=20`; excess requests receive JSON `429`. Notification routes alone set WebSocket `Upgrade` and `Connection` headers.

## DNS and scaling behavior

`conf.d/00-upstreams.conf` defines seven NGINX OSS `upstream` groups. Each group has a shared `zone`, a Docker service-name server using `resolve`, and an upstream keepalive pool. The NGINX resolver is Docker embedded DNS at `127.0.0.11` with `valid=10s`; this supports startup when services are absent and refreshes changed or scaled service addresses without reloading NGINX.

On the Compose network, Docker registers service names and can return multiple A records for scaled replicas. NGINX can use those addresses for upstream connections. DNS refresh can lag a restart or scaling change by up to 10 seconds. NGINX OSS provides passive failure detection; it does not actively probe application endpoints such as `/health/ready` without NGINX Plus or an external health-check system. Microservices stay unpublished on host ports; the gateway is the sole published application entry point. MongoDB retains its development-only loopback binding.

## Headers, errors, and HTTPS extension point

The gateway forwards standard `Host` and `X-Forwarded-*` headers plus `X-Request-ID`. It preserves an incoming request ID or generates one when absent, returns it in the response, and includes it in access logs. Proxy timeouts are 5 seconds to connect and 30 seconds to send/read (60 seconds for Notification WebSockets). Proxy application errors pass through; gateway-generated 502, 503, and 504 responses use distinct JSON bodies.

Future TLS termination can be added as a separate server block in `conf.d/10-gateway.conf` (for example, `listen 443 ssl;`) with certificates mounted by a deployment configuration. No TLS listener, certificate, or production cloud configuration is active in this development setup.

## Configuration files

- `Dockerfile`: exact NGINX image tag, modular config copies, and build-time `nginx -t`.
- `nginx.conf`: worker settings, JSON default type, `server_tokens off`, and query-safe logs.
- `conf.d/00-upstreams.conf`: DNS resolver, upstream groups, request-ID map, WebSocket map, and rate limit.
- `conf.d/10-gateway.conf`: HTTP listener, health route, JSON error handlers, route includes, and TLS extension comment.
- `includes/proxy-params.conf`: common proxy headers.
- `includes/routes/`: one route module per service.
