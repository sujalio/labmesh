# Kafka Foundation

Phase 6 adds Apache Kafka as durable domain event streaming infrastructure. This is a single-node KRaft development broker; **zero producers, consumers, event schemas, or event-processing logic are implemented**.

**Current verification status:** The pinned `apache/kafka:3.9.2` broker is healthy with wildcard listener binds, and the four required topics were created and verified. Version 3.9.2 includes the upstream fix for the Kafka 3.9.0 KRaft listener validation issue ([KAFKA-18281](https://issues.apache.org/jira/browse/KAFKA-18281)). See the Phase 6 report for the live results.

## KRaft and topic governance

The broker runs in combined broker/controller KRaft mode and does not use ZooKeeper. Local development uses a replication factor of one because there is one broker, and three partitions per initial topic to establish a modest parallelism baseline without adding brokers. `KAFKA_AUTO_CREATE_TOPICS_ENABLE=false` requires topics to be explicitly declared and initialized instead of allowing misspelled or unexpected topic names to appear automatically.

`infra/kafka/config/init-topics.sh` uses `--create --if-not-exists` to initialize the four approved topics. Re-running it is safe and lists the resulting topics at the end.

## Listeners

| Listener   | Address                                | Use                                                              |
| ---------- | -------------------------------------- | ---------------------------------------------------------------- |
| Internal   | `INTERNAL://kafka:9092`                | Container-to-container traffic over the Compose network.         |
| Controller | `CONTROLLER://kafka:9093`              | KRaft controller quorum traffic.                                 |
| External   | `EXTERNAL://127.0.0.1:9094` by default | Local host debugging tools; configurable with `KAFKA_HOST_PORT`. |

Applications in the Compose network should use `kafka:9092`. The host-published port binds only to loopback.

## Initial topics

| Topic             | Planned future role                                                |
| ----------------- | ------------------------------------------------------------------ |
| `request-events`  | Request lifecycle changes and request-to-resource coordination.    |
| `resource-events` | Resource registration, availability, and state changes.            |
| `job-events`      | Scheduling decisions, job lifecycle, and execution-worker results. |
| `user-events`     | User/account lifecycle and audit-related domain events.            |

These are reserved architectural roles only; no service currently publishes or consumes them.

## Persistence and cluster identity

Kafka stores its KRaft metadata and topic partitions under `/var/lib/kafka/data` on the named `kafka_data` volume (Compose volume name `labmesh_kafka_data`). Keep the configured `CLUSTER_ID` stable when recreating the broker against this volume; changing it would make the persisted KRaft metadata incompatible. Kafka uses `KAFKA_LOG_DIRS=/var/lib/kafka/data`, not the image's temporary combined-log path.

## Local startup and verification

Include the authenticated stack overlays when validating the full configuration. On an already-running stack, start only the Kafka services with `--no-deps` so existing services are not restarted:

```powershell
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml up -d --no-deps kafka
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml up -d --no-deps kafka-init
```

Read-only checks:

```powershell
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml ps -a
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml exec -T kafka /opt/kafka/bin/kafka-topics.sh --version
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml exec -T kafka /opt/kafka/bin/kafka-metadata-quorum.sh --bootstrap-server localhost:9092 describe --status
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --describe
```

See `docs/phase-reports/phase-6-report.md` for the verified runtime state and repository checks.
