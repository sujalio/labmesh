# Phase 0: Manual Review Checklist

> **Status:** Pending User Review  
> **Phase:** 0 (Rules & Architecture Definition)  
> **Document:** 05-manual-review-checklist.md  

---

## Instructions for Reviewer

This checklist provides a structured framework to manually verify the Phase 0 architecture and project rules before proceeding to Phase 1. 

- Perform this review by inspecting the documents in `docs/phase-0/`.
- Verify that each requirement meets expectations.
- Complete the evaluation table at the bottom of this document by recording **Pass**, **Needs changes**, or **Blocked** for each review area.
- Open decisions are recorded and mapped to their designated future roadmap phases; they are formally tracked and do not imply that every future implementation detail must be settled before Phase 1.
- **Do not approve or proceed to Phase 1 until Phase 0 documentation and rules are satisfactorily resolved.**

---

## Detailed Review Areas

### Area 1: First-Release Scope and Exclusions
- [ ] Document confirms that initial resources are **simulated compute resources** only.
- [ ] Workloads are restricted to **predefined, safe job types**.
- [ ] Arbitrary user code execution is explicitly listed as out of scope.
- [ ] Physical hardware/device integrations (e.g., physical 3D printers, GPUs, IoT hardware, lab equipment) are explicitly excluded from the first release.
- [ ] AI features are explicitly marked as out of scope.
- [ ] Exactly two user roles (`user` and `admin`) are defined without extraneous sub-roles.
- [ ] No unverified numeric throughput, latency, or capacity targets are invented.

### Area 2: Seven-Service Boundaries, Separate Workers, and Data Ownership
- [ ] Exactly seven microservices are documented:
  1. Auth Service
  2. Request Service
  3. Resource Service
  4. Scheduler Service
  5. Job Service
  6. Notification Service
  7. Audit Service
- [ ] The Worker Layer is clearly defined as a separate, horizontally scalable execution tier and **not** an eighth microservice.
- [ ] Each microservice has strict, exclusive ownership over its own business data.
- [ ] No cross-service direct database reads or writes are permitted.
- [ ] Workers do not own persistent business data collections.

### Area 3: Distinction Between Reservation-Only and Job Flows
- [ ] Workflow 1 clearly defines the reservation-only flow (allocating a future time slot without immediate job execution).
- [ ] Workflow 2 clearly defines the job submission and execution lifecycle.
- [ ] Reservations and Jobs have separate lifecycle states and distinct records.

### Area 4: Time Windows and Overlap Rules
- [ ] Time windows are explicitly documented as stored in **UTC**.
- [ ] Time intervals are formally defined as half-open: `[start, end)`.
- [ ] The boundary condition is explicitly clear: a reservation ending at 11:00 UTC does not overlap a reservation starting at 11:00 UTC.
- [ ] The authoritative consistency check is enforced within MongoDB transactions on the scheduler-owned allocation/version document.
- [ ] Redis is clearly designated as supporting (caching/contention reduction) and **never** the final guarantee against double booking.

### Area 5: Cancellation, Recovery, and Resource Safety Behavior
- [ ] Cancellation semantics explicitly state that cancellation cannot guarantee immediate cessation of running physical or simulated operations.
- [ ] Running job cancellation enters a cancellation-in-progress state (`CANCELLING`) with attempt in `ABORT_REQUESTED`.
- [ ] Job transitions to `CANCELLED` only when sufficient evidence confirms cancellation has completed under the execution model.
- [ ] A timeout or missed acknowledgement alone does not prove the worker stopped; unverified outcomes escalate to the quarantined `UNCERTAIN` state.
- [ ] Queued commands are not assumed to be directly revocable from RabbitMQ; workers must perform a mandatory pre-execution check/claim against the Job Service.
- [ ] The concurrency race between a worker claiming a queued attempt and a user cancelling it is explicitly recorded as a case for implementation and tests to resolve in Phase 7.
- [ ] Releasing a reservation does not imply that a resource is immediately safe for reuse; marking a reservation released is explicitly distinguished from establishing that a resource is safe for reuse.
- [ ] Missed heartbeats are strictly treated as **evidence of suspicion**, not proof that execution has stopped.
- [ ] Selecting another resource alone is explicitly documented as **not** proving that a retry is safe.
- [ ] Automatic reassignment requires **both** an explicitly `retry-safe` (idempotent) job **and** execution-environment safeguards (resource-side fencing or verified worker termination).
- [ ] If required safeguards cannot be established, automatic retry is prohibited and the workload escalates to the uncertain-outcome process.
- [ ] Stale results from an invalidated older attempt are strictly prevented from overwriting a newer attempt’s authoritative state.
- [ ] A late result from an uncertain attempt is retained as evidence and evaluated through an authorized or verified resolution process, rather than automatically overwriting current job state.
- [ ] An uncertain outcome remains quarantined until an authorized person or verified system action establishes the true outcome; no administrative retry policy is silently approved.

### Area 6: Dual Messaging Strategy (Kafka vs. RabbitMQ) & Task Acknowledgement
- [ ] Apache Kafka is designated strictly for **domain events** (historical, past-tense, broadcast).
- [ ] RabbitMQ is designated strictly for **execution commands** and worker task coordination (imperative, point-to-point, load-balanced).
- [ ] Workers receive execution commands and authoritatively check or claim the attempt through the Job Service before starting.
- [ ] Task acknowledgement in RabbitMQ is tied to a durable handoff or completion; receipt alone is explicitly documented as insufficient to prevent task loss upon worker crash.
- [ ] If message acknowledgement occurs after a durable claim but before completion, an additional durable recovery mechanism must detect abandoned or expired claims and make a safe recovery decision.
- [ ] Acknowledgement after completed processing is noted as an alternative; exact strategy remains an open decision for Phase 7 to validate with worker crash tests.
- [ ] Redeliveries and duplicate commands are expected and handled via attempt IDs and state guards.
- [ ] Acknowledgements alone are not claimed to promise or guarantee exactly-once execution.

### Area 7: Message Delivery, Idempotency, and Outbox Scope
- [ ] The messaging decision is narrowed: LabMesh explicitly does **not** claim end-to-end exactly-once execution across its services, brokers, workers, and external effects.
- [ ] Standardized on at-least-once delivery with idempotent processing.
- [ ] The planned Transactional Outbox pattern is documented to address the database-and-message dual-write gap when correctly implemented.
- [ ] Documentation notes that duplicate publications and consumer redeliveries still require consumer-side deduplication.
- [ ] Idempotency, attempt IDs, and heartbeats are not claimed to prevent all duplicate execution or physical side effects on an unfenced resource.

### Area 8: Diagram and Specification Consistency
- [ ] The Mermaid component diagram in `02-service-responsibilities.md` accurately reflects Users, NGINX, the 7 services, separate Workers, Simulator, MongoDB, Redis, Kafka, and RabbitMQ.
- [ ] The component diagram is explicitly labeled as a planned architecture, not an implementation.
- [ ] The component diagram does not depict the worker pool as an eighth microservice.
- [ ] The 4 Mermaid state diagrams in `03-workflows-and-state-models.md` are labeled **proposed**.
- [ ] State diagrams distinguish a `Job` from a `JobAttempt`.
- [ ] `UNCERTAIN` is consistently represented as a resolvable quarantined state (with proposed resolution paths in the attempt diagram) rather than an unresolvable terminal endpoint.
- [ ] Cancellation-in-progress (`CANCELLING` / `ABORT_REQUESTED`) and evidence-based completion are accurately reflected.

### Area 9: Open Decisions Tracking Across Roadmap Phases
- [ ] Open decisions are tracked for resolution in their designated future roadmap phases without implying that every future implementation detail must be settled before Phase 1.
- [ ] Deterministic tie-breaker rule is recorded as open *(Phase 5: Requests and basic scheduling)*.
- [ ] Heartbeat frequency and suspicion thresholds are recorded as open *(Phase 4: Resource management and simulated health / Phase 8: Failure detection and recovery)*.
- [ ] Retry limits and backoff schedules are recorded as open *(Phase 8: Failure detection and recovery)*.
- [ ] Outbox relay approach is recorded as open *(Phase 6: Reliable event-driven communication)*.
- [ ] Backlog queuing vs immediate rejection is recorded as open *(Phase 5: Requests and basic scheduling)*.
- [ ] Cancellation timeouts and uncertain escalation are recorded as open *(Phase 7: Job lifecycle and worker execution / Phase 8: Failure detection and recovery)*.
- [ ] Early reservation release and cleanup verification are recorded as open *(Phase 5: Requests and basic scheduling)*.
- [ ] Administrative resolution workflow and retry policy for `UNCERTAIN` jobs are recorded as open *(Phase 8: Failure detection and recovery)*.
- [ ] Worker claim vs user cancellation race resolution is recorded as open *(Phase 7: Job lifecycle and worker execution)*.
- [ ] Worker task acknowledgement strategy and long-running job handling are recorded as open *(Phase 7: Job lifecycle and worker execution)*.
- [ ] Resource-side fencing mechanisms are recorded as open *(Phase 8: Failure detection and recovery)*.
- [ ] Database topology & credential segmentation are recorded as open *(Phase 1: Project foundation)*.
- [ ] WebSocket multi-node scaling is recorded as open *(Phase 9: Notifications, audit, and dashboard)*.
- [ ] User registration and bootstrap policy are recorded as open *(Phase 3: Authentication and gateway)*.
- [ ] Request vs Job intake boundaries are recorded as open *(Phase 2: MVC structure)*.

---

## Reviewer Sign-Off Table

Please complete the following table. Leave status as pending until your review is complete:

| Review Area | Status (`Pass` / `Needs changes` / `Blocked`) | Reviewer Notes | Date |
| :--- | :--- | :--- | :--- |
| **1. First-Release Scope & Exclusions** | *Pending review* | | |
| **2. Microservice Boundaries & Workers** | *Pending review* | | |
| **3. Reservation vs. Job Distinction** | *Pending review* | | |
| **4. UTC Half-Open Overlap Rules** | *Pending review* | | |
| **5. Cancellation & Failure Recovery** | *Pending review* | | |
| **6. Dual Messaging Strategy** | *Pending review* | | |
| **7. At-Least-Once & Idempotency** | *Pending review* | | |
| **8. Diagram & Spec Consistency** | *Pending review* | | |
| **9. Open Decisions Resolution** | *Pending review* | | |

---

## Final Review Decision

- [ ] **Approved to Proceed to Phase 1** (All areas marked `Pass` and open decisions clarified)
- [ ] **Changes Requested** (Revisions required in Phase 0 documentation before proceeding)
- [ ] **Blocked** (Critical architecture or requirement ambiguity requires discussion)

*Reviewer Signature / Handle:* ___________________________  
*Date:* ___________________________
