# Phase 0: Project Scope and System Boundaries

> **Status:** Planned / Under Review  
> **Phase:** 0 (Rules & Architecture Definition)  
> **Document:** 01-project-scope.md  

---

## 1. Project Overview & Core Objective

**LabMesh** is a planned backend-focused, event-driven platform designed to orchestrate shared resources, schedule reservations, execute workloads asynchronously, and manage failure recovery across distributed workers and resources.

The core objective of LabMesh is to provide a reliable, transparent scheduling and execution environment where shared resources are managed without conflicts, double-bookings, or lost execution states.

---

## 2. Initial Use Case: Simulated Compute Resources

For the first release, LabMesh focuses strictly on **simulated compute resources** running **predefined, safe job types**.

- **Simulated Resources:** Rather than interacting directly with physical hardware or varied third-party hardware drivers, the initial system operates against simulated compute units exhibiting controllable properties (e.g., availability status, simulated execution durations, simulated failures, and heartbeat signals).
- **Predefined Safe Jobs:** Workloads are limited to a fixed catalog of pre-configured, parameterized, safe tasks. The system **does not execute arbitrary user-supplied code**, shell scripts, unverified binaries, or untrusted containers.

---

## 3. In-Scope Capabilities (First Release)

The planned first release encompasses the following capabilities:

1. **User Authentication and Role-Based Access Control:**
   - Support for two distinct roles: `user` and `admin`.
   - Token-based authentication using JWT.
2. **Resource Inventory & Status Tracking:**
   - Cataloging simulated compute resources with health, operational status (enabled/disabled), and compatibility attributes.
   - Heartbeat ingestion and tracking via Redis to monitor liveliness.
3. **Time-Window Reservations:**
   - Ability for users to request future reservations for resources.
   - Authoritative reservation scheduling using UTC timestamps and half-open time intervals `[start, end)`.
   - Strict conflict prevention guaranteeing that overlapping time windows on the same resource cannot be confirmed.
4. **Predefined Job Submission & Scheduling:**
   - Ability for users to submit jobs selecting from supported safe job types.
   - Resource compatibility matching, health verification, and deterministic candidate selection.
5. **Asynchronous Execution & Worker Layer:**
   - Horizontally scalable worker pool consuming execution commands via RabbitMQ.
   - Authoritative attempt claiming and guarded acknowledgement to prevent silent task loss upon worker crash.
   - Periodic heartbeat emission and execution progress tracking.
   - Reporting completion or failure states back to the core services.
6. **Failure Detection & Recovery:**
   - Detecting missing heartbeats as suspicion of worker or resource unresponsiveness (not proof of termination).
   - Automated re-assignment and retry exclusively when a job is designated as retry-safe AND verified termination or resource-side fencing can be established.
   - Transitioning workloads with unverified or ambiguous outcomes to an explicit quarantined `UNCERTAIN` state requiring authorized intervention.
7. **Cancellation Lifecycle:**
   - User-initiated cancellation of pending requests, future reservations, or in-flight jobs.
   - Transitioning running jobs through a cancellation-in-progress state, becoming cancelled only when verified under the execution model, or escalating to `UNCERTAIN` if termination cannot be established safely.
8. **Event Distribution, Notifications & Audit:**
   - Domain event broadcasting via Apache Kafka.
   - Real-time client updates over WebSockets.
   - Immutable audit logging for state transitions and operations.

---

## 4. Explicit Out-of-Scope Items

To maintain a disciplined development boundary, the following areas are strictly out of scope for the initial release:

- **Arbitrary User Code Execution:** No execution of raw scripts, custom binaries, docker-in-docker execution, or unvetted user code.
- **Physical Hardware & Device Integrations:** No direct physical driver integration with real-world 3D printers, physical laboratory instruments, bare-metal servers, physical IoT development boards, or physical GPUs.
- **Artificial Intelligence Features:** No AI-driven scheduling heuristics, natural language query interfaces, predictive failure models, or autonomous agent integrations.
- **Dynamic Cloud Autoscaling:** No automated provisioning or scaling of external cloud VM infrastructure.
- **Multi-Tenant Billing & Invoicing:** No financial transactions, metering tariffs, or payment processing pipelines.
- **Unverified Numeric Limits and Performance Targets:** Phase 0 does not define or assume synthetic throughput numbers (e.g., jobs/sec), cluster scale limits, or hard latency SLA guarantees without benchmark evidence.

---

## 5. User Roles and Permissions

The initial release defines exactly two roles:

1. **`user`:**
   - Can submit resource requests for future reservations.
   - Can submit supported predefined jobs.
   - Can view the status, progress, and history of their own requests, reservations, and jobs.
   - Can request cancellation of their own pending reservations or jobs.
2. **`admin`:**
   - Inherits all `user` capabilities.
   - Can manage the resource catalog (register, enable, disable simulated resources).
   - Can view system-wide reservation schedules, active jobs, audit logs, and worker health.
   - Can inspect and intervene in workloads flagged with uncertain execution outcomes.
   - Can cancel any reservation or job across the platform when necessary for maintenance or conflict resolution.

---

## 6. Glossary

- **Resource:** A distinct execution unit or capability provider managed by LabMesh. In the initial release, all resources are simulated compute resources with defined attributes (enabled state, health, capability tags).
- **Resource Request:** A user-submitted demand specifying desired capabilities, time window, or job requirements to be scheduled by the system.
- **Reservation:** An authoritative, scheduled allocation of a specific resource across a defined time window `[start, end)` in UTC.
- **Job:** A discrete workload adhering to a predefined, safe job type submitted by a user for asynchronous execution.
- **Job Attempt:** A single, uniquely identified execution run of a job by an assigned worker. A job may have multiple attempts over its lifecycle due to retries or failures.
- **Worker:** An independent, horizontally scalable execution process that pulls execution commands from RabbitMQ, validates authorization and claims attempts with the Job Service, executes simulated job tasks, emits regular heartbeats, and reports execution milestones.
- **Domain Event:** A historical record of a business occurrence published to Apache Kafka (e.g., `ReservationConfirmed`, `JobCompleted`) consumed by any interested service.
- **Execution Command:** A targeted, point-to-point instruction sent via RabbitMQ directing an execution worker to carry out a specific job attempt (e.g., `ExecuteJobAttempt`, `CancelJobAttempt`).
- **Heartbeat:** A periodic, transient liveliness signal written to Redis by an active resource simulator or worker. A missing heartbeat constitutes evidence of suspicion, not proof that execution has terminated.
- **Resource Fencing / Safety Mechanism:** A planned control mechanism ensuring an unresponsive or previous worker has terminated and cannot interact with or mutate a shared resource before another attempt begins.
- **Uncertain State (`UNCERTAIN`):** A quarantined lifecycle state for a job or attempt whose execution outcome or termination status cannot be safely established, requiring authorized human intervention or later verified system action to resolve.

---

## 7. Open Decisions

The following details are not yet agreed and require resolution before or during subsequent phases:

1. **Deterministic Tie-Breaker Policy:** When multiple resources satisfy compatibility, health, and availability criteria for a request, what exact deterministic tie-breaker should be applied (e.g., lowest resource ID, least recently utilized, or lowest total allocated hours)? *(Phase 5: Requests and basic scheduling)*
2. **Heartbeat Cadence and Expiration Thresholds:** What are the exact heartbeat emission intervals and timeout durations before declaring a resource or worker suspicious? *(Phase 4: Resource management and simulated health for resources; Phase 8: Failure detection and recovery for worker monitoring)*
3. **Maximum Retry Bounds and Backoff:** What is the default maximum number of attempts and backoff schedule allowed for retry-safe jobs before escalating to a terminal failure or manual intervention? *(Phase 8: Failure detection and recovery)*
4. **User Registration & Bootstrap Policy:** Will user registration be open, invite-only, or provisioned solely by an administrator during system initialization? *(Phase 3: Authentication and gateway)*
5. **Administrative Resolution Policy for Uncertain Jobs:** What formal permissions, verification steps, and interface workflows govern how an authorized user resolves a quarantined `UNCERTAIN` job? *(Phase 8: Failure detection and recovery)*
