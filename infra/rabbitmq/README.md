# RabbitMQ foundation

RabbitMQ holds asynchronous job tasks between the future Job Service and Execution Workers. This phase provides infrastructure and topology only. Zero producers, consumers, retry handlers, or job execution logic are implemented.

The broker uses pinned `rabbitmq:4.0.9-management-alpine`, the named `labmesh_rabbitmq_data` volume, and a fixed `hostname: rabbitmq`. The fixed hostname preserves the Erlang node name `rabbit@rabbitmq` and its Mnesia data path across container recreations. AMQP and the Management UI bind only to host loopback; containers reach `rabbitmq:5672` internally. The default local UI address is <http://127.0.0.1:15672>; on this Windows host it is <http://127.0.0.1:15673> because port 15672 cannot be bound.

| Exchange              | Type           | Routing key   | Queue               |
| --------------------- | -------------- | ------------- | ------------------- |
| `labmesh.jobs.direct` | durable direct | `job.execute` | `execute-job-queue` |
| `labmesh.jobs.direct` | durable direct | `job.retry`   | `retry-job-queue`   |
| `labmesh.jobs.direct` | durable direct | `job.cancel`  | `cancel-job-queue`  |
| `labmesh.jobs.dlx`    | durable direct | `job.dead`    | `dead-letter-queue` |

The execute, retry, and cancel queues are durable classic queues. Each has `x-dead-letter-exchange=labmesh.jobs.dlx` and `x-dead-letter-routing-key=job.dead`. The dead-letter queue is durable and has no dead-letter arguments.

`rabbitmq-init` imports the secret-free `definitions.json` after the broker is healthy. Boot-time `definitions.local.path` can skip seeding `RABBITMQ_DEFAULT_USER` and `RABBITMQ_DEFAULT_PASS`; post-start import lets the non-guest account be seeded first. Importing the same topology again is idempotent. Local credentials live only in ignored `.env`.

For manual verification, use all six Compose overlays and `--no-deps` when targeting RabbitMQ services. For example:

```powershell
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml -f compose.rabbitmq.yaml ps -a
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml -f compose.rabbitmq.yaml exec -T rabbitmq rabbitmqctl list_queues name durable auto_delete arguments
docker compose -f compose.yaml -f compose.auth.yaml -f compose.gateway.yaml -f compose.redis.yaml -f compose.kafka.yaml -f compose.rabbitmq.yaml exec -T rabbitmq rabbitmqctl list_bindings source_name destination_name routing_key
```
