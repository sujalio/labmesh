# Phase 0: Architecture Decision Records (ADRs)

> **Status:** Planned / Under Review  
> **Phase:** 0 (Rules & Architecture Definition)  
> **Document:** 04-architecture-decisions.md  

---

## ADR 001: Monorepo Organization

### Context
LabMesh is an event-driven system composed of multiple distinct microservices (Auth, Request, Resource, Scheduler, Job, Notification, Audit), a separate worker execution layer, a frontend dashboard, and shared contracts/documentation. We need a repository structure that simplifies development, versioning, and coordinated evolution during early phases without introducing cross-service code coupling.

### Planned Decision
Organize the project as a single Git repository (monorepo) containing isolated directories for each microservice, the worker layer, shared packages/libraries (such as contracts and utilities), documentation, and deployment manifests.

### Reason
- Keeps documentation, API contracts, domain event definitions, and service code synchronized across rapid development iterations.
- Facilitates unified local containerized orchestration via Docker Compose.
- Avoids the overhead of managing separate Git repositories and release versioning tooling across seven microservices during initial development.

### Consequences & Limitations
- Requires discipline to prevent developers from bypassing service boundaries via direct code imports of private modules across services.
- Shared code must be restricted strictly to shared schemas, data transfer contracts, and utilities.

### Open Questions
- What workspace tooling (e.g., npm/pnpm workspaces, Turborepo, or Nx) will be selected? *(Phase 1: Project foundation)*

---

## ADR 002: Seven-Service Boundary and Decoupled Worker Layer

### Context
The system manages distinct operational domains: user authentication, intake of requests, inventory cataloging, conflict-free scheduling, job execution tracking, client notification, and compliance auditing. In addition, job execution requires scalable, potentially long-running compute tasks.

### Planned Decision
Decompose the backend into exactly seven core microservices:
1. **Auth Service**
2. **Request Service**
3. **Resource Service**
4. **Scheduler Service**
5. **Job Service**
6. **Notification Service**
7. **Audit Service**

The Worker Layer is maintained as a separate, horizontally scalable execution pool. It is explicitly **not** an eighth microservice.

### Reason
- Isolates discrete business responsibilities with well-defined transactional boundaries.
- Separates high-frequency, long-running, or resource-heavy execution tasks (workers) from responsive API and scheduling engines.
- Allows independent horizontal scaling of workers without scaling API microservices.

### Consequences & Limitations
- Increases operational complexity relative to a monolithic architecture (e.g., network latency, distributed failure modes).
- Requires robust event bus and command queue infrastructure from the outset.

### Open Questions
- What are the precise boundary conditions and API contracts between Request Service and Job Service intake? *(Phase 2: MVC structure)*

---

## ADR 003: Strict Per-Service Data Ownership

### Context
In distributed microservices, sharing a central database or permitting cross-service table access creates hidden coupling, compromises transaction boundaries, and leads to uncontrolled concurrency issues.

### Planned Decision
Each microservice strictly owns its business data records and private database collections. No service may read or write another service’s persistent store directly. All cross-service data sharing must occur asynchronously via Kafka domain events or synchronously via explicit REST API queries.

### Reason
- Ensures complete autonomy over database schema evolution and technology selection.
- Prevents cross-service database locks and conflicting transactions.
- Clarifies authoritative responsibility for data consistency.

### Consequences & Limitations
- Aggregation across services requires client-side composition, API federation, or local read-optimized projections maintained via domain event subscriptions.
- Queries spanning multiple domains (e.g., viewing user details alongside full job history) require event-driven projection synchronization.

### Open Questions
- Will services utilize dedicated logical databases within a shared MongoDB instance during local development, and how will access credentials be segmented? *(Phase 1: Project foundation)*

---

## ADR 004: Dual-Broker Architecture (Kafka for Events, RabbitMQ for Commands)

### Context
LabMesh requires both historical broadcasting of state changes across multiple decoupled services (e.g., logging, client notifications, projection updates) and point-to-point, load-balanced, acknowledged execution command dispatch to worker pools.

### Planned Decision
Adopt a dual-broker messaging architecture:
1. **Apache Kafka** is designated strictly for **domain events** (e.g., `ReservationConfirmed`, `JobCompleted`, `ResourceSuspicious`).
2. **RabbitMQ** is designated strictly for **execution commands** and worker coordination (e.g., `ExecuteJobAttempt`, `CancelJobAttempt`, progress reports).
3. **Command Processing and Acknowledgement:**
   - A worker receiving an execution command must check or claim the current attempt through a durable, authoritative Job Service operation before starting execution.
   - The RabbitMQ message acknowledgement is tied to a clearly defined durable handoff (e.g., recorded durable claim in the Job Service) or completed task processing, ensuring that a worker crash does not silently drop an unfinished task. Receipt alone is explicitly insufficient.
   - If a message is acknowledged after a durable claim but before execution completes, an additional durable recovery mechanism must detect abandoned or expired claims and make a safe recovery decision (e.g., redispatch, create a new attempt, or mark the job `UNCERTAIN`).
   - Alternatively, acknowledgement after completed processing may be considered, subject to the chosen broker visibility timeouts and long-running-task design.
   - Redelivery and duplicate commands are expected in an at-least-once model and are handled idempotently using unique Attempt IDs and guarded state transitions.
   - The exact acknowledgement strategy remains an open implementation decision for Phase 7: Job lifecycle and worker execution, and must be tested with a worker crash after claim and before completion. Acknowledgements alone do not promise or guarantee exactly-once execution.

### Reason
- **Kafka** provides immutable, replayable, partition-ordered topic logs well-suited for multiple independent consumer groups (Notification, Audit, Scheduler projections).
- **RabbitMQ** offers flexible queue-based routing, round-robin competing consumer dispatch, fine-grained message acknowledgements, and dead-lettering ideal for dispatching compute tasks to worker pools.

### Consequences & Limitations
- Introduces two separate message broker infrastructures to operate, monitor, and maintain.
- Developers must clearly understand the conceptual boundary between a domain event (historical, past tense, broadcast) and an execution command (imperative, targeted, actionable).

### Open Questions
- What message acknowledgement timeouts, lease renewals, and dead-letter queue policies will be established in RabbitMQ for long-running workloads? *(Phase 7: Job lifecycle and worker execution / Phase 6: Reliable event-driven communication)*

---

## ADR 005: MongoDB-Authoritative Reservation Consistency and Supporting Role of Redis

### Context
Preventing double-booking of shared resources is a critical platform requirement. Scheduling conflicts occur when competing requests simultaneously attempt to reserve overlapping time windows on the same resource.

### Planned Decision
1. **Authoritative Consistency in MongoDB:** MongoDB is the authoritative source of truth for reservation commitments and conflict prevention.
2. **Time Window Standard:** All reservation windows are stored in UTC using the half-open interval `[start, end)`. A reservation ending at 11:00 does not overlap one starting at 11:00.
3. **Reservation Protocol:**
   - The Scheduler Service owns a dedicated allocation/version document per resource.
   - Within a MongoDB multi-document transaction, the Scheduler mutates this allocation document, queries active reservations on that resource for any `[start, end)` overlap, and inserts or modifies the reservation.
   - Competing transactions that encounter write conflicts or overlapping windows abort, retry the entire selection and checking workflow, and re-evaluate candidate availability.
   - Every state change affecting resource availability must adhere to this exact protocol.
4. **Supporting Role of Redis:** Redis may be utilized to reduce database contention (e.g., temporary distributed locks or preliminary availability caches), but **a Redis lock alone must never be treated as the final guarantee against double booking**.

### Reason
- Redis is an in-memory store susceptible to lock expiration before transaction completion, split-brain scenarios under network partitions, or replication lag during failovers.
- MongoDB multi-document transactions on the authoritative allocation document provide strict ACID guarantees and deterministic serialization at the database layer.

### Consequences & Limitations
- MongoDB transactions introduce write contention when many requests target the same resource simultaneously; failed transactions must back off and retry.
- All availability-altering operations must be routed through the Scheduler Service's transactional protocol.
- Distinguish marking a reservation released from establishing that a resource is safe for reuse: Releasing a reservation record merely updates the database schedule; a resource only becomes safe for reuse when prior worker termination or resource-side fencing is positively established.

### Open Questions
- What backoff and retry algorithm (e.g., exponential backoff with full jitter) will be adopted for contending transactions? *(Phase 5: Requests and basic scheduling)*
- How is early reservation release coordinated with verified resource cleanup? *(Phase 5: Requests and basic scheduling / Phase 7: Job lifecycle and worker execution)*

---

## ADR 006: At-Least-Once Delivery, Idempotent Processing, and Transactional Outbox

### Context
In distributed systems, network partitions, broker rebalances, and service restarts create scenarios where messages may be retransmitted or delivered out of sequence. Furthermore, updating a local database and publishing a message across network boundaries risks dual-write inconsistencies if a failure occurs between the two actions.

### Planned Decision
1. **Narrowed Messaging Decision:** LabMesh adopts an **at-least-once message delivery with idempotent processing** model. The project explicitly does **not** claim end-to-end exactly-once execution across its services, brokers, workers, and external side effects.
2. **Idempotent Consumers:** All consumers of domain events and execution commands must implement idempotent message handling (e.g., message deduplication tables, attempt ID verification, and state transition guards).
3. **Transactional Outbox Pattern (Planned):** To bridge the database-and-message dual-write gap, services plan to use a Transactional Outbox. State mutations and outbound message records are committed together in the same local MongoDB transaction. A background relay publisher reads outbox records and emits them to the broker.
4. **Reliability Scope Boundaries:** While the outbox pattern resolves the dual-write gap when correctly implemented, duplicate publications and at-least-once consumer redeliveries still occur and require consumer-side deduplication. Idempotency guards and attempt tracking reduce state corruption, but do not inherently prevent physical side effects if a task begins executing before a cancellation or timeout is processed.

### Reason
- At-least-once delivery with idempotency provides high operational resilience without relying on fragile or unprovable distributed coordination assumptions.
- The transactional outbox prevents lost events or phantom events caused by partial failures during service operations.

### Consequences & Limitations
- All consumer handlers must track processed message identifiers or enforce strict state machine guards.
- Outbox publishers require polling or change-data-capture mechanisms, introducing a slight propagation latency.

### Open Questions
- Will the outbox publisher rely on MongoDB Change Streams or a scheduled polling mechanism? *(Phase 6: Reliable event-driven communication)*

---

## ADR 007: Heartbeat Suspicion, Safe Retries, Attempt Identifiers, and Uncertain Outcomes

### Context
Distributed workers executing jobs may crash, freeze, suffer network partitions, or experience slow execution. The system must monitor liveliness and recover when possible, while preventing accidental duplicate executions of unsafe tasks or data corruption from late updates.

### Planned Decision
1. **Heartbeat as Suspicion, Not Proof:** A missed heartbeat emitted to Redis is strictly **evidence of suspicion**, never definitive proof that an execution has terminated. A worker may still be computing while isolated.
2. **Dual Prerequisites for Safe Reassignment:** Selecting another resource alone does **not** prove that a retry is safe. Automatic recovery and reassignment to another compatible resource are strictly permitted **only when both conditions are satisfied**:
   - The job type is explicitly marked as **`retry-safe`** (idempotent, safe to repeat without cumulative side effects under the relevant conditions).
   - **Resource-side fencing, verified termination, or another explicitly justified safety mechanism** is established, guaranteeing that the previous worker cannot continue modifying the resource.
   - If the required safeguards cannot be established, the system must **not** automatically retry; it must escalate to the uncertain-outcome process.
3. **Attempt Identifiers and Late-Update Protection:** Every execution run is assigned a distinct, monotonically increasing `JobAttempt` ID. When an attempt is suspected lost, it is invalidated.
   - Stale results from an invalidated older attempt are strictly prevented from overwriting a newer attempt’s authoritative state.
   - A late result from an uncertain attempt must **not** automatically overwrite current job state; it is retained as evidence and evaluated through an authorized or verified resolution process.
   - Rejecting late updates protects database state, but does **not** by itself stop the old worker's physical execution or fence access to a shared resource.
4. **Quarantined Uncertain Outcomes:** If an unresponsiveness event, heartbeat loss, abort timeout, or ambiguous failure occurs on a job that is **not retry-safe**, or where resource fencing cannot be established, the job transitions to the quarantined state: **`UNCERTAIN`**. Automatic retry is prohibited.
5. **Resolution of Uncertain State:** An uncertain outcome remains quarantined and unresolved until an authorized person or a later verified system action establishes the true outcome. The system does not silently approve an administrative retry policy.

### Reason
- Prevents catastrophic side effects (e.g., duplicate execution of irreversible jobs or corrupting shared resources).
- Eliminates race conditions where an unresponsive worker finishes late and overwrites the state of a reassigned retry worker in the database.
- Provides clear operational safety boundaries for mission-critical resources.

### Consequences & Limitations
- Workloads that encounter ambiguous failures or worker unresponsiveness without verifiable fencing will stop and require human review.
- System must maintain attempt histories and reject stale messages.
- Neither idempotency, attempt IDs, nor heartbeat monitoring alone prevent all duplicate physical side effects on an unfenced resource.

### Open Questions
- What administrative UI controls, verification steps, and audit metadata will be required to resolve an `UNCERTAIN` state? *(Phase 8: Failure detection and recovery)*
- What specific technical mechanism (e.g., generational leases, simulated reset signals) will provide resource-side fencing during retries? *(Phase 8: Failure detection and recovery)*

---

## ADR 008: Initial Scope Limitation to Simulated Compute Resources

### Context
Developing drivers, safety interlocks, and hardware fault handlers for real-world devices (such as 3D printers, physical GPUs, or laboratory instruments) is highly complex and error-prone. Early development must validate distributed scheduling and consistency protocols first.

### Planned Decision
Limit the initial release strictly to **simulated compute resources** and **predefined safe job types**. Physical hardware integrations, arbitrary user code execution, and AI features are explicitly excluded.

### Reason
- Allows complete testing and validation of concurrency, reservations, failover, and event flows without hardware dependencies.
- Eliminates security and sandbox escape risks associated with arbitrary user-supplied code.
- Establishes a solid, verified baseline before introducing physical device drivers or external hardware interfaces in future phases.

### Consequences & Limitations
- Initial capabilities cannot operate physical laboratory hardware or run arbitrary user scripts.
- Workloads are confined to simulated tasks with controlled durations and deterministic outcomes.

### Open Questions
- What simulation parameters (e.g., simulated failure injection rates, execution durations) should be configurable for developer testing? *(Phase 4: Resource management and simulated health)*
