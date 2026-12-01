# Phase 0: Workflows and State Models

> **Status:** Planned / Under Review  
> **Phase:** 0 (Rules & Architecture Definition)  
> **Document:** 03-workflows-and-state-models.md  

---

## 1. End-to-End System Workflows

This document defines the core lifecycle flows of LabMesh as numbered, sequential procedures.

### Workflow 1: A User Requests a Future Reservation

1. **Submission:** An authenticated `user` or `admin` submits a reservation request through NGINX to the **Request Service**, specifying the desired resource capability profile and a target time window `[start, end)` in UTC.
2. **Intake Validation:** The Request Service validates the request format (verifying that `start < end` and timestamps are valid future UTC values) and persists a `ResourceRequest` record with status `SUBMITTED`.
3. **Event Publication:** The Request Service publishes a `ResourceRequestSubmitted` domain event to Apache Kafka.
4. **Candidate Discovery:** The **Scheduler Service** consumes the event and queries the **Resource Service** (or its local read-projection) for candidate resources that are:
   - Compatible with requested capability tags.
   - Marked as `enabled` administratively.
   - In a healthy operational state (active heartbeats in Redis).
5. **Deterministic Selection:** If multiple candidates are eligible, the Scheduler applies the configured deterministic tie-breaker (e.g., lowest resource ID) to select a single candidate.
6. **Authoritative Consistency Protocol:**
   - The Scheduler Service opens a MongoDB multi-document transaction.
   - It reads and mutates the candidate's unique, scheduler-owned allocation/version document.
   - It checks all active reservations for that resource to ensure no overlap exists within the half-open interval `[start, end)`. (A reservation ending at 11:00 does not overlap one starting at 11:00).
   - If a conflict or concurrent update is detected, the transaction aborts and retries the entire selection process.
   - If available, it inserts a new `Reservation` record with status `CONFIRMED` and commits the transaction.
7. **Confirmation Broadcast:** The Scheduler Service publishes a `ReservationConfirmed` domain event to Kafka.
8. **Client Notification:** The Request Service updates the `ResourceRequest` status to `SCHEDULED`, and the **Notification Service** pushes a real-time confirmation to the user's dashboard via WebSockets.

---

### Workflow 2: A User Submits a Supported Job

1. **Job Intake:** An authenticated user submits a job specification to the **Job Service**, selecting a predefined safe job type and required input parameters.
2. **Safety Verification:** The Job Service validates that the selected job type belongs to the approved safe catalog and contains no arbitrary commands or executable scripts.
3. **Record Creation:** The Job Service persists a `Job` record in state `SUBMITTED`.
4. **Scheduling Coordination:** The Job Service coordinates with the Scheduler Service (or awaits an associated reservation confirmation) to allocate an appropriate resource for the execution duration.
5. **Queueing & Attempt Creation:** Once a resource reservation is secured, the Job Service transitions the `Job` state to `QUEUED`. It creates a uniquely identified `JobAttempt` record (e.g., Attempt #1) in state `DISPATCHED`.
6. **Command Dispatch:** The Job Service dispatches an `ExecuteJobAttempt` execution command via **RabbitMQ** to the target worker queue, including the Job ID, Attempt ID, resource identifier, and job parameters.

---

### Workflow 3: A Worker Executes a Job and Reports Progress and Completion

1. **Command Ingestion & Attempt Claim:** An available worker in the separate Worker Layer consumes the `ExecuteJobAttempt` command from RabbitMQ. Before commencing execution, the worker checks or claims the current attempt through a durable, authoritative Job Service operation, verifying that the attempt is still authorized, valid, and not cancelled.
2. **Guarded Acknowledgement & Attempt Initialization:**
   - The RabbitMQ message acknowledgement is tied to a clearly defined durable handoff (e.g., successful durable claim recorded by Job Service) or completed processing, ensuring that a worker crash does not silently lose an unfinished task. Receipt alone is explicitly insufficient.
   - If a message is acknowledged after a durable claim but before execution completes, an additional durable recovery mechanism must detect abandoned or expired claims and make a safe recovery decision. Depending on the known outcome and safety conditions, recovery may redispatch, create a new attempt, or mark the job `UNCERTAIN`.
   - Alternatively, acknowledgement after completed processing may be considered, subject to the chosen broker and long-running-task design.
   - Redelivery and duplicate commands are expected in an at-least-once model and are handled idempotently using the unique Attempt ID and guarded state transitions.
   - *Planned Validation Note:* The exact acknowledgement strategy remains an open implementation decision for Phase 7: Job lifecycle and worker execution, and must be tested with a worker crash after claim and before completion. Acknowledgements alone do not promise or guarantee exactly-once execution.
   - The worker transitions its local attempt state to `RUNNING` and begins executing the predefined task against the assigned simulated resource.
3. **Heartbeat Emission:** Throughout execution, the worker periodically emits heartbeat timestamps to Redis associated with its worker ID and active attempt ID.
4. **Progress Reporting:** As execution milestones are reached, the worker publishes `JobAttemptProgress` messages (including percentage complete and attempt ID) to RabbitMQ.
5. **Progress Ingestion:** The Job Service consumes progress messages, updates the attempt record, and emits `JobProgressUpdated` domain events to Kafka, which the Notification Service pushes to the user.
6. **Execution Completion:** Upon successful task finish, the worker publishes a `JobAttemptCompleted` message to RabbitMQ with execution outputs.
7. **Verification & Finalization:**
   - The Job Service verifies that the message's Attempt ID matches the current active attempt for that job. Stale results from an invalidated older attempt are kept from overwriting a newer attempt's authoritative state.
   - If a late result arrives from an attempt that was previously marked `UNCERTAIN`, it must **not** automatically overwrite the current job state. Instead, it is retained as evidence and evaluated through an authorized or verified resolution process.
   - For valid active attempts, the Job Service marks the `JobAttempt` as `SUCCEEDED`.
   - The Job Service transitions the `Job` to `COMPLETED`.
   - The Job Service publishes a `JobCompleted` domain event to Kafka.
8. **Audit & Release:** The **Audit Service** logs the completion event, and the Scheduler Service marks the reservation window fulfilled. Note that marking a reservation fulfilled or released in the scheduler is distinct from establishing that the underlying physical or simulated resource is safe for reuse.

---

### Workflow 4: A User Cancels a Request or Job

1. **Cancellation Request:** A user requests cancellation of an active entity via the API:
   - **For an unallocated Resource Request:** The Request Service transitions `ResourceRequest` to `CANCELLED`, emits `ResourceRequestCancelled` to Kafka, and stops further scheduling.
   - **For an unstarted Reservation:** The Scheduler Service transitions the `Reservation` to `CANCELLED` within a MongoDB transaction, updates the allocation document, and publishes `ReservationCancelled`.
   - **For a Queued Job:**
     - A queued command cannot be assumed to be directly revocable from RabbitMQ once published.
     - Instead, the Job Service transitions the `Job` to `CANCELLING` (or `CANCELLED` if safely fenced) and marks the attempt as cancelled in its authoritative store.
     - When a worker picks up the queued command, its mandatory pre-execution check/claim against the Job Service detects the cancellation and aborts immediately without executing.
     - *Concurrency Race Edge Case:* The race between a worker claiming a queued attempt and a user cancelling it is an explicit edge case that implementation and tests in Phase 7: Job lifecycle and worker execution must resolve.
2. **For a Running Job (Cancellation-in-Progress):**
   - The Job Service transitions the `Job` to a cancellation-in-progress state: **`CANCELLING`**.
   - The Job Service flags the active `JobAttempt` as **`ABORT_REQUESTED`**.
   - The Job Service publishes a `CancelJobAttempt` command to RabbitMQ targeting the specific worker and attempt ID.
3. **Execution Reality Boundary:**
   > [!WARNING]
   > Cancellation cannot guarantee immediate cessation of physical or simulated operations. The worker attempts a graceful halt of the running process, releases locks, and cleans up temporary state.
4. **Evidence-Based Cancellation Completion:**
   - The job transitions to **`CANCELLED`** only when there is sufficient evidence, under the chosen execution model, that cancellation has completed (e.g., worker acknowledges the halt and responds with `JobAttemptAborted`).
   - The Job Service marks the `JobAttempt` as `ABORTED`, transitions the parent `Job` to `CANCELLED`, and emits `JobCancelled` to Kafka.
5. **Unverified Stoppage & Escalation to Uncertain:**
   > [!CAUTION]
   > A timeout or missed acknowledgement alone does **not** prove that the worker has stopped running. If worker cessation cannot be safely verified within the configured threshold, the job must not be marked `CANCELLED`. Instead, the job and attempt transition to **`UNCERTAIN`** to prevent unsafe reuse or double allocation.
6. **Reservation & Resource Safety Boundary:**
   - Releasing a reservation or marking a resource as available does **not** imply that the resource becomes safe to reuse merely because cancellation was requested or a heartbeat was missed.
   - Releasing the resource for subsequent workloads requires verified worker termination, resource-side fencing, or clean state restoration.

---

### Workflow 5: A Worker or Resource Stops Sending Heartbeats

1. **Heartbeat Interruption:** A worker process or simulated compute resource experiences a crash, network partition, or unresponsiveness, ceasing its periodic writes to Redis.
2. **TTL Expiration:** The heartbeat TTL in Redis expires without renewal.
3. **Suspicion Flagging:**
   > [!IMPORTANT]
   > In LabMesh, a missed heartbeat is strictly **evidence of suspicion**, not definitive proof that execution has stopped. The worker might still be actively computing while partitioned from Redis.
4. **Detection:**
   - If a resource simulator misses heartbeats, the Resource Service flags the resource as `SUSPICIOUS` and publishes `ResourceSuspicious` to Kafka.
   - If a worker misses heartbeats during a running job, the Job Service flags the active `JobAttempt` as `SUSPECTED_LOST`.
5. **No Implicit Stoppage:** Marking an attempt as suspected lost does **not** by itself stop the worker's physical execution or fence access to the underlying resource. The system must verify safety before taking further automated action.

---

### Workflow 6: A Retry-Safe Job Is Reassigned to Another Compatible Resource

1. **Dual Reassignment Prerequisites:**
   > [!IMPORTANT]
   > Selecting another resource alone does **not** prove that a retry is safe. Automatic reassignment and retry of a suspected failed workload strictly requires **both** of the following conditions:
   > 1. **Retry-Safe Job:** The job definition must be explicitly marked as `retry-safe` (idempotent, safe to repeat without cumulative side effects under the relevant conditions).
   > 2. **Execution-Environment Safeguards:** The system must establish verified worker termination, resource-side fencing (e.g., revoking credentials, resetting the simulated unit, or generational leasing), or another explicitly justified safety mechanism appropriate to that resource.
   > 
   > If the required safeguards cannot be established, the system must **not** automatically retry; it must escalate to Workflow 7 (the uncertain-outcome process).
2. **Attempt Fencing & Late-Update Protection:**
   - The Job Service marks the unresponsive attempt (e.g., Attempt #1) as `TIMED_OUT_OR_LOST`.
   - The Job Service increments the active attempt sequence to Attempt #2.
   - *Limitation Note:* Rejecting late updates from Attempt #1 prevents stale updates from overwriting job state in the database, but does **not** by itself stop the old worker or fence its access to a shared resource.
3. **Resource Re-Evaluation & Reservation Safety Boundary:**
   - If the original resource is flagged `SUSPICIOUS` or cannot be fenced, the Job Service requests the Scheduler Service to identify a different compatible, enabled, and healthy resource.
   - *Reservation Release vs. Resource Safety:* Distinguish marking the original reservation released in the Scheduler Service from establishing that the original resource is safe for reuse. Releasing a reservation record merely updates the database schedule; a resource only becomes safe for reuse when prior worker termination or resource-side fencing is positively established.
4. **New Allocation:** The Scheduler Service reserves the new candidate resource using the MongoDB transactional allocation protocol.
5. **Dispatching Retry:**
   - The Job Service initializes `JobAttempt` #2 in state `DISPATCHED`.
   - A new `ExecuteJobAttempt` command containing Attempt ID #2 is dispatched to RabbitMQ.
   - The Job Service publishes a `JobRetrying` domain event to Kafka.
6. **Execution Resumption:** A new worker claims Attempt #2 and executes the workload from the beginning. If the dual prerequisites in Step 1 cannot be established, automated retry is prohibited and the job escalates to Workflow 7.

---

### Workflow 7: A Job Has an Uncertain Outcome and Cannot Safely Be Retried Automatically

1. **Condition Trigger:** A worker or resource ceases heartbeats, abort acknowledgement times out, or a partial failure occurs under conditions where:
   - The job is **not retry-safe**, OR
   - Resource-side fencing or verified worker termination cannot be established.
2. **Prohibition of Automatic Retry:**
   > [!CAUTION]
   > The system must never automatically retry non-idempotent, unfenced, or ambiguously failed tasks, as doing so risks duplicate execution, corrupted resource state, or hazardous side effects.
3. **Transition to Quarantined Uncertain State:**
   - The Job Service marks the active `JobAttempt` as `UNCERTAIN`.
   - The Job Service transitions the parent `Job` to the quarantined state: **`UNCERTAIN`**.
4. **Incident Broadcast:** The Job Service publishes a `JobUncertain` domain event to Kafka.
5. **Administrative Escalation:**
   - The Notification Service alerts administrators via the Admin Dashboard.
   - The Audit Service records a detailed incident log with the last known heartbeat timestamp, attempt state, and fencing status.
6. **Unresolved Until Verified:**
   - An uncertain outcome remains quarantined and unresolved until an authorized person or a later verified system action establishes the true outcome.
   - *Open Decision Note:* The platform does not silently approve an automatic or administrative retry policy. Whether an administrator can force a retry after manual inspection, or whether only terminal resolution (`COMPLETED` or `FAILED`) is permitted, remains an open decision.

---

## 2. Proposed State Models

The following state machine diagrams define the proposed operational states. All models are **proposed** and subject to review and final approval.

### 2.1. Resource Request State Model (Proposed)

Manages the lifecycle of a user's intent to obtain a reservation or job execution slot.

```mermaid
stateDiagram-v2
    [*] --> SUBMITTED : User submits request
    SUBMITTED --> PENDING_SCHEDULING : Syntax & params validated
    PENDING_SCHEDULING --> SCHEDULED : Scheduler confirms reservation
    PENDING_SCHEDULING --> REJECTED : No compatible/available resource
    PENDING_SCHEDULING --> CANCELLED : User cancels before scheduling
    SUBMITTED --> CANCELLED : User cancels immediately
    SCHEDULED --> [*]
    REJECTED --> [*]
    CANCELLED --> [*]
```

- **Transitions Needing Approval:** Whether a `REJECTED` request may automatically transition back to `PENDING_SCHEDULING` if the user elects to wait in a backlog queue, or whether a rejection is strictly terminal.

---

### 2.2. Reservation State Model (Proposed)

Manages the authoritative time allocation `[start, end)` on a specific resource.

```mermaid
stateDiagram-v2
    [*] --> CONFIRMED : Committed via MongoDB transaction
    CONFIRMED --> ACTIVE : Window start reached & resource ready
    ACTIVE --> COMPLETED : Window end reached & cleanup verified
    CONFIRMED --> CANCELLED : Cancelled before start window
    ACTIVE --> CANCELLED : Cancelled during active window & halt verified
    COMPLETED --> [*]
    CANCELLED --> [*]
```

- **Transitions Needing Approval:** Clarification on whether early release of an `ACTIVE` reservation automatically shifts the resource window to open availability for other users or remains locked until the original `end` time.
- **Resource Safety Boundary:** Releasing a reservation does **not** imply that a resource is safe for immediate reallocation. Safe reuse strictly requires verification that prior execution has ceased and any necessary reset or fencing procedure has completed.

---

### 2.3. Job State Model (Proposed)

Tracks the overarching business workload across potentially multiple attempts.

```mermaid
stateDiagram-v2
    [*] --> SUBMITTED : Job specification ingested
    SUBMITTED --> QUEUED : Reservation secured & ready for dispatch
    QUEUED --> RUNNING : Worker claims attempt & begins execution
    QUEUED --> CANCELLING : User cancels while queued (worker claim aborts)
    RUNNING --> RUNNING : Attempt failed & retry-safe AND resource fenced (spawn new attempt)
    RUNNING --> COMPLETED : An attempt succeeded
    RUNNING --> FAILED : Attempts exhausted or non-retryable failure
    RUNNING --> UNCERTAIN : Heartbeat lost / ambiguous outcome (non-retryable or unfenced)
    RUNNING --> CANCELLING : User requests cancellation while running
    CANCELLING --> CANCELLED : Verified cancellation completion
    CANCELLING --> UNCERTAIN : Cancellation unverified / timeout without proof
    UNCERTAIN --> COMPLETED : Verified system action or authorized manual resolution
    UNCERTAIN --> FAILED : Verified system action or authorized manual resolution
    COMPLETED --> [*]
    FAILED --> [*]
    CANCELLED --> [*]
```

- **Quarantined Status of `UNCERTAIN`:** `UNCERTAIN` is a quarantined lifecycle state awaiting authorized resolution or verified system evidence. It is not an unmodifiable terminal state, but automated transitions or retries out of `UNCERTAIN` are strictly prohibited.
- **Transitions Needing Approval:** The specific policies and interfaces for resolving `UNCERTAIN` jobs. Whether an administrator can force a manual retry from `UNCERTAIN`, or whether only terminal resolution (`COMPLETED` or `FAILED`) is permitted, remains an open decision.

---

### 2.4. Job Attempt State Model (Proposed)

Tracks a single, isolated execution attempt dispatched to a specific worker.

```mermaid
stateDiagram-v2
    [*] --> DISPATCHED : Command dispatched to RabbitMQ
    DISPATCHED --> RUNNING : Worker authoritatively claims attempt & starts
    DISPATCHED --> ABORTED : Worker detects cancellation upon pre-execution claim
    RUNNING --> SUCCEEDED : Task completed successfully
    RUNNING --> FAILED : Worker reports execution failure
    RUNNING --> ABORT_REQUESTED : Cancellation command sent to worker
    ABORT_REQUESTED --> ABORTED : Worker confirms verified halt & cleanup
    ABORT_REQUESTED --> UNCERTAIN : Abort unverified / timeout without proof
    RUNNING --> TIMED_OUT_OR_LOST : Heartbeat missed (retry-safe & resource fenced)
    RUNNING --> UNCERTAIN : Heartbeat missed / outcome ambiguous (non-retryable or unfenced)
    UNCERTAIN --> RESOLVED_TERMINAL : Authorized manual or verified system resolution
    UNCERTAIN --> ABANDONED : Quarantined and superseded by verified action
    SUCCEEDED --> [*]
    FAILED --> [*]
    TIMED_OUT_OR_LOST --> [*]
    ABORTED --> [*]
    RESOLVED_TERMINAL --> [*]
    ABANDONED --> [*]
```

- **Quarantine and Resolution of `UNCERTAIN` Attempts:** An attempt in `UNCERTAIN` is quarantined rather than treated as an unresolvable terminal state; proposed transitions (`RESOLVED_TERMINAL`, `ABANDONED`) represent an authorized manual or verified system action. The exact resolution policy remains an open decision for Phase 8: Failure detection and recovery.
- **Handling Late and Stale Results:**
  - A late result arriving from an attempt that was placed in `UNCERTAIN` must **not** automatically overwrite the current job state. It may be retained as telemetry or audit evidence and evaluated through an authorized or verified resolution process.
  - Stale results from an invalidated older attempt (such as `TIMED_OUT_OR_LOST`) are strictly prevented from overwriting a newer attempt’s authoritative state.
  - Rejecting late updates protects database consistency, but does **not** stop the old worker's execution or fence its access to a shared resource. Physical safety requires explicit resource-side fencing or verified termination.

---

## 3. Open Decisions

1. **Backlog Queuing vs. Immediate Rejection:** Should requests that cannot be immediately scheduled be placed in a waiting queue or rejected outright with an immediate notification? *(Phase 5: Requests and basic scheduling)*
2. **Cancellation Timeout and Uncertain-Outcome Escalation:** What specific timeout duration governs the transition from `CANCELLING` / `ABORT_REQUESTED` to `UNCERTAIN` when worker acknowledgement is missing? *(Phase 7: Job lifecycle and worker execution / Phase 8: Failure detection and recovery)*
3. **Early Reservation Release and Resource Cleanup Verification:** Whether early cancellation of an active reservation permits immediate reallocation, and how resource cleanup is verified before release. *(Phase 5: Requests and basic scheduling)*
4. **Administrative Resolution and Retry Policy for Uncertain Jobs:** What formal permissions and workflows govern the resolution of `UNCERTAIN` jobs, and whether manual retries may be authorized. *(Phase 8: Failure detection and recovery)*
5. **Worker Claim vs. User Cancellation Concurrency Race:** The exact transactional locking or conditional update mechanism to resolve races between a worker claiming a queued attempt and a user cancelling it. *(Phase 7: Job lifecycle and worker execution)*
6. **Worker RabbitMQ Task Acknowledgement and Long-Running Tasks:** The specific acknowledgement handoff protocol (early ack with abandoned-claim recovery vs late ack) and how long-running jobs maintain message leases without broker timeout. *(Phase 7: Job lifecycle and worker execution)*
7. **Resource-Side Fencing Implementation:** Technical mechanisms (e.g., token revocation, hardware power-cycling, simulator reset) used to ensure an unresponsive worker cannot mutate a resource after reassignment. *(Phase 8: Failure detection and recovery)*
