# Redis Foundation

Phase 5 adds an authenticated, persistent Redis 7.4.2 service as infrastructure only. **No LabMesh service, worker, or gateway currently connects to Redis or executes Redis operations.**

## Planned roles and key namespaces

Future phases may use Redis for distributed resource locks, heartbeat TTL tracking, session/read caching, and rate limiting. These are planned roles; none are implemented by this foundation.

| Use                | Planned key pattern       |
| ------------------ | ------------------------- |
| Resource lock      | `lock:resource:<id>`      |
| Resource heartbeat | `resource:<id>:heartbeat` |
| User session       | `session:<userId>`        |
| User rate limit    | `rate_limit:<userId>`     |

Future cache keys must set explicit TTLs so they expire before Redis reaches its memory limit.

## Persistence and memory policy

Redis enables AOF persistence with `appendfsync everysec` and stores data in the named `redis_data` volume mounted at `/data`. `maxmemory` is `256mb` and `maxmemory-policy noeviction`. `noeviction` is required for lock safety because Redis must not evict lock keys to make room for other writes; writes that exceed the limit fail instead. Cache consumers must assign explicit TTLs and handle write failures.

## Security and access

The Redis password is supplied through the local `.env` variable `REDIS_PASSWORD`; Compose fails configuration when it is empty or unset. No password is stored in `redis.conf` or this documentation. The host port binds to `127.0.0.1` by default. Redis listens on its container interface for communication over the Compose default network.

Always include the authenticated stack overlays when starting Redis, and use `--no-deps redis` when adding it to an already-running stack:

```powershell
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml up -d --no-deps redis
```

Safe authenticated check (the password is read from the container environment and is not printed):

```powershell
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli ping'
```

Expected output: `PONG`. Never put the password in command-line arguments or logs.
