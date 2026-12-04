# Audit Service

Audit records are stored in MongoDB and appended idempotently from configured Kafka topics. Admin-only routes are mounted at `/` and exposed through `/api/v1/audit/`. Audit records are immutable through the HTTP API; there are no update or delete routes.
