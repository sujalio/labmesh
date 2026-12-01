# Phase 0: Service Responsibilities and Architecture Boundaries

> **Status:** Planned / Under Review  
> **Phase:** 0 (Rules & Architecture Definition)  
> **Document:** 02-service-responsibilities.md  

---

## 1. Architectural Overview & Boundaries

LabMesh follows a distributed, event-driven microservices architecture. To ensure high cohesion, low coupling, and predictable concurrency, the system strictly enforces the following principles:

1. **Strict Data Ownership:** Each microservice exclusively owns its business data store collections. Direct cross-service database access or foreign-table mutations are strictly prohibited.
2. **Asynchronous Decoupling:** Communication between microservices relies on **Apache Kafka** for broadcasting historical domain events and **RabbitMQ** for point-to-point execution commands.
3. **Dedicated Worker Layer:** The worker layer is a separate, horizontally scalable compute tier. It is **not** an eighth microservice and does not own persistent domain data.

---

## 2. Microservice Profiles

The core platform consists of exactly seven microservices, each with defined boundaries and responsibilities.

### 2.1. Auth Service
- **Purpose:** Manages user authentication, identity records, credential verification, and role-based permissions.
- **Owned Business Data:** User accounts, credential hashes, assigned roles (`user`, `admin`), active session tokens.
- **Main Responsibilities:**
  - Authenticate users via credentials and issue signed JWTs.
  - Verify and manage user roles.
  - Protect user credential privacy.
- **Planned Event Interfaces:**
  - *Publishes (Kafka):* `UserRegistered`, `UserRoleChanged` (planned).
  - *Consumes (Kafka):* None.
- **Boundaries:** Does not handle resource requests, reservation state, or job dispatch. Does not query or manipulate other services' stores.

### 2.2. Request Service
- **Purpose:** Serves as the user-facing intake service for resource reservation and job execution requests.
- **Owned Business Data:** Resource request records (request parameters, requested time window, user identity reference, request status).
- **Main Responsibilities:**
  - Validate syntax, parameters, and validity of user requests.
  - Record and maintain user request entities.
  - Allow users to query and cancel their active requests prior to scheduling.
- **Planned Event Interfaces:**
  - *Publishes (Kafka):* `ResourceRequestSubmitted`, `ResourceRequestCancelled` (planned).
  - *Consumes (Kafka):* `ReservationConfirmed`, `ReservationRejected`, `JobScheduled`, `JobRejected` (planned).
- **Boundaries:** Does not evaluate resource availability or perform scheduling logic. Does not directly mutate reservations or resource catalog items.

### 2.3. Resource Service
- **Purpose:** Maintains the inventory, specifications, and operational states of all resources (simulated compute resources in the initial release).
- **Owned Business Data:** Resource catalog records (resource ID, resource name, capability tags, administrative status `enabled`/`disabled`, registered metadata).
- **Main Responsibilities:**
  - Catalog available resources and their static capabilities.
  - Provide administrative interfaces to enable or disable resources.
  - Track dynamic resource health and ingest heartbeat liveliness records stored temporarily in Redis.
- **Planned Event Interfaces:**
  - *Publishes (Kafka):* `ResourceRegistered`, `ResourceStatusUpdated`, `ResourceSuspicious` (planned).
  - *Consumes (Kafka):* None.
- **Boundaries:** Does not manage reservations or time windows. Does not dispatch jobs to resources.

### 2.4. Scheduler Service
- **Purpose:** The authoritative decision engine that matches valid requests to compatible resources and books non-overlapping reservations.
- **Owned Business Data:** Authoritative reservation records and per-resource allocation/version documents (used for transaction-level concurrency control).
- **Main Responsibilities:**
  - Evaluate UTC half-open time intervals `[start, end)`.
  - Filter candidate resources by compatibility, health, administrative status (`enabled`), and existing schedule availability.
  - Apply deterministic tie-breaking to pick candidate resources.
  - Enforce concurrency control via MongoDB multi-document transactions on the scheduler-owned allocation document to prevent double-booking.
- **Planned Event Interfaces:**
  - *Publishes (Kafka):* `ReservationConfirmed`, `ReservationRejected`, `ReservationCancelled` (planned).
  - *Consumes (Kafka):* `ResourceRequestSubmitted`, `ResourceStatusUpdated` (planned).
- **Boundaries:** Does not manage execution queues, worker pools, or job attempts. Dedicated strictly to scheduling and reservation commitments.

### 2.5. Job Service
- **Purpose:** Manages the lifecycle, execution progress, retry policies, and terminal states of user-submitted jobs.
- **Owned Business Data:** Job specifications, job lifecycle states, job attempt tracking records (attempt sequence, assigned worker ID, attempt status, failure logs).
- **Main Responsibilities:**
  - Validate submitted jobs against the predefined safe job catalog.
  - Coordinate with Scheduler Service or react to confirmed reservations to prepare execution.
  - Dispatch execution commands to workers via RabbitMQ.
  - Authoritatively track and validate attempt claims to resolve concurrency races (e.g., worker claiming an attempt while a user requests cancellation). If message acknowledgement occurs upon durable claim prior to task completion, maintain durable tracking of claim state and timeouts to detect and recover abandoned claims.
  - Ingest attempt heartbeats and execution progress reports.
  - Coordinate retries for retry-safe workloads upon failure or worker unresponsiveness only when resource-side fencing or verified termination can be ensured; quarantine unverified or ambiguous failures as `UNCERTAIN`.
- **Planned Event Interfaces:**
  - *Publishes (Kafka):* `JobSubmitted`, `JobStarted`, `JobProgressUpdated`, `JobCompleted`, `JobFailed`, `JobUncertain`, `JobCancelled` (planned).
  - *Publishes (RabbitMQ):* `ExecuteJobAttempt`, `CancelJobAttempt` (planned).
  - *Consumes (RabbitMQ):* `JobAttemptProgress`, `JobAttemptCompleted`, `JobAttemptFailed`, `JobAttemptAborted` (planned).
  - *Consumes (Kafka):* `ReservationConfirmed`, `ResourceSuspicious` (planned).
- **Boundaries:** Does not execute compute tasks itself; relies exclusively on the Worker Layer. Does not mutate reservation schedules directly.

### 2.6. Notification Service
- **Purpose:** Translates internal platform events into real-time user-facing notifications.
- **Owned Business Data:** Client connection session mapping, subscription preferences, notification delivery logs.
- **Main Responsibilities:**
  - Maintain active WebSocket connections with client dashboards.
  - Consume domain events from Kafka and push formatted updates to authenticated subscribers.
- **Planned Event Interfaces:**
  - *Publishes (Kafka):* None.
  - *Consumes (Kafka):* `ReservationConfirmed`, `ReservationCancelled`, `JobStarted`, `JobProgressUpdated`, `JobCompleted`, `JobFailed`, `JobUncertain` (planned).
- **Boundaries:** Strictly downstream consumer. Does not initiate business transactions or write to upstream service data stores.

### 2.7. Audit Service
- **Purpose:** Records an immutable, append-only historical audit trail for compliance, forensic debugging, and administrative oversight.
- **Owned Business Data:** Immutable audit log collection.
- **Main Responsibilities:**
  - Ingest domain events across the platform and persist structured audit records.
  - Provide read-only query APIs for administrators.
- **Planned Event Interfaces:**
  - *Publishes (Kafka):* None.
  - *Consumes (Kafka):* Subscribes broadly to all domain event topics (planned).
- **Boundaries:** Passive, read-only consumer. Does not alter operational system states or execute workflow logic.

---

## 3. Worker Layer & Simulator (Separate Execution Tier)

### 3.1. Worker Layer
- **Architectural Role:** Horizontally scalable compute workers. This is **not an eighth microservice**, but an execution worker pool operating outside the core API services.
- **Owned Business Data:** None. Workers are stateless execution runtimes.
- **Main Responsibilities:**
  - Receive `ExecuteJobAttempt` commands from RabbitMQ.
  - Check or claim the current attempt through a durable, authoritative Job Service operation before starting execution, verifying that the attempt is still valid and has not been cancelled.
  - Acknowledge messages based on a defined durable handoff or completion strategy (receipt alone is explicitly insufficient to ensure a worker crash does not silently lose an unfinished task). If a message is acknowledged after a durable claim but before execution completes, an additional durable recovery mechanism must detect abandoned or expired claims and make a safe recovery decision (e.g., redispatch, create a new attempt, or escalate to `UNCERTAIN`). Alternatively, acknowledgement after completed processing may be considered, subject to broker visibility timeouts and long-running-task design. The exact strategy remains open for Phase 7: Job lifecycle and worker execution, and must be validated under worker crash scenarios. Acknowledgements alone do not promise or guarantee exactly-once execution.
  - Handle potential command redeliveries or duplicates idempotently using the attempt identifier and guarded state transitions.
  - Execute predefined, safe job procedures in an isolated environment against simulated resources.
  - Emit regular execution heartbeats into Redis.
  - Publish progress milestones and terminal results back to RabbitMQ.
  - Listen for and react to `CancelJobAttempt` instructions, reporting verified halt status.
- **Boundaries:** Has no direct access to MongoDB business collections. Operates solely through message-driven command/response channels, Job Service coordination APIs, and Redis heartbeats.

### 3.2. Resource Simulator
- **Architectural Role:** An auxiliary background component used during development and testing to emulate compute resource behavior.
- **Responsibilities:**
  - Simulates resource availability, load, latency, and telemetry.
  - Emits resource-level heartbeats into Redis to simulate online/offline states and unresponsiveness.
- **Boundaries:** No authoritative decision-making. Interacts via Redis heartbeats and Resource Service management APIs.

---

## 4. Planned Component Diagram

> [!NOTE]
> The following Mermaid diagram illustrates the planned target architecture and messaging relationships. It represents a planned design, not an implemented system.

```mermaid
flowchart TD
    subgraph Clients["Clients"]
        User["User Dashboard (React)"]
        Admin["Admin Dashboard (React)"]
    end

    subgraph Ingress["Ingress / Reverse Proxy"]
        NGINX["NGINX Reverse Proxy / Load Balancer"]
    end

    subgraph Services["Core Microservices (Node.js / Express)"]
        AuthSvc["Auth Service"]
        ReqSvc["Request Service"]
        ResSvc["Resource Service"]
        SchedSvc["Scheduler Service"]
        JobSvc["Job Service"]
        NotifSvc["Notification Service"]
        AuditSvc["Audit Service"]
    end

    subgraph DataStorage["Persistence Layer (Isolated Databases)"]
        AuthDB[("Auth DB\n(MongoDB)")]
        ReqDB[("Request DB\n(MongoDB)")]
        ResDB[("Resource DB\n(MongoDB)")]
        SchedDB[("Scheduler DB\n(MongoDB)")]
        JobDB[("Job DB\n(MongoDB)")]
        AuditDB[("Audit DB\n(MongoDB)")]
    end

    subgraph SharedCoordination["Coordination & Caching"]
        RedisNode[("Redis\n(Heartbeats, Locks & Cache)")]
    end

    subgraph MessageBrokers["Message Infrastructure"]
        KafkaBus[["Apache Kafka\n(Domain Events)"]]
        RabbitMQBus[["RabbitMQ\n(Execution Commands)"]]
    end

    subgraph ExecutionTier["Execution Tier (Separate)"]
        WorkerPool["Worker Pool\n(Horizontally Scalable)"]
        ResSim["Resource Simulator"]
    end

    %% Client and Ingress traffic
    User -->|HTTP / REST| NGINX
    Admin -->|HTTP / REST| NGINX
    User -.->|WebSockets| NGINX
    Admin -.->|WebSockets| NGINX

    NGINX --> AuthSvc
    NGINX --> ReqSvc
    NGINX --> ResSvc
    NGINX --> SchedSvc
    NGINX --> JobSvc
    NGINX -.->|WebSocket Proxy| NotifSvc
    NGINX --> AuditSvc

    %% Per-service data ownership (strictly private stores)
    AuthSvc --- AuthDB
    ReqSvc --- ReqDB
    ResSvc --- ResDB
    SchedSvc --- SchedDB
    JobSvc --- JobDB
    AuditSvc --- AuditDB

    %% Redis interactions
    ResSvc -.->|Read/Write Resource Liveliness| RedisNode
    SchedSvc -.->|Contention Reduction Cache| RedisNode
    JobSvc -.->|Read Worker Liveliness| RedisNode
    WorkerPool -.->|Write Worker Heartbeats| RedisNode
    ResSim -.->|Write Resource Heartbeats| RedisNode

    %% Kafka Event Streams
    AuthSvc -->|Publish Events| KafkaBus
    ReqSvc -->|Publish / Consume Events| KafkaBus
    ResSvc -->|Publish Events| KafkaBus
    SchedSvc -->|Publish / Consume Events| KafkaBus
    JobSvc -->|Publish / Consume Events| KafkaBus
    KafkaBus -->|Consume Events| NotifSvc
    KafkaBus -->|Consume All Events| AuditSvc

    %% RabbitMQ Execution Commands
    JobSvc -->|Publish Execution Commands| RabbitMQBus
    RabbitMQBus -->|Consume Execution Commands| WorkerPool
    WorkerPool -->|Publish Attempt Status| RabbitMQBus
    RabbitMQBus -->|Consume Attempt Status| JobSvc

    %% Simulator link
    ResSim -.->|Simulate State| WorkerPool
```

---

## 5. Open Decisions

1. **Exact Event Naming Schema:** Formalization of Kafka topic naming conventions and JSON event schemas across all services. *(Phase 6: Reliable event-driven communication)*
2. **RabbitMQ Queue Topology:** Specific queue declarations, routing keys, dead-letter exchanges, and worker priority structures. *(Phase 6: Reliable event-driven communication)*
3. **Database Topology:** Whether isolated per-service databases reside on a single shared MongoDB cluster (logical isolation via distinct database names and credentials) or physically isolated clusters in production. *(Phase 1: Project foundation)*
4. **WebSocket Session Management:** Strategy for multi-node Notification Service horizontal scaling (e.g., Redis Pub/Sub backplane for WebSocket connections). *(Phase 9: Notifications, audit, and dashboard)*
5. **Worker Task Acknowledgement Strategy:** The exact RabbitMQ acknowledgement protocol (e.g., early manual ack upon durable claim accompanied by abandoned-claim recovery vs. late manual ack upon completed execution) and how to manage long-running tasks without broker timeouts. *(Phase 7: Job lifecycle and worker execution)*
6. **Worker Claim vs. Cancellation Concurrency Race:** The precise transaction/fencing mechanism used when a worker attempts to claim an attempt concurrently with a user cancellation request. *(Phase 7: Job lifecycle and worker execution)*
7. **Resource-Side Fencing Mechanisms:** Specific implementation mechanisms (e.g., capability leases, hardware/simulator reset signals, generation counters) to ensure an old worker cannot access a resource after reassignment. *(Phase 8: Failure detection and recovery)*
