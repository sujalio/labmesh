# Notification Service

Notification logs are stored in MongoDB and consumed idempotently from configured Kafka topics. All routes are mounted at `/` and exposed through the gateway under `/api/v1/notifications/`. Access requires a LabMesh HS256 access token. Owners can list, read, and mark their notifications delivered; administrators can query across users and create or update notification records. WebSocket delivery is represented in the schema for future transport.
