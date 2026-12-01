# Phase 1: Manual Testing Guide

> **Phase:** 1 (Project Foundation)  
> **Target Service:** Auth Service Shell & MongoDB Replica Set  
> **Status:** Pending User Execution

---

## Instructions for Reviewer

This manual testing guide provides sequential, copy-pasteable PowerShell steps to verify the Phase 1 implementation without writing code.

- Execute each step in a Windows PowerShell console inside the project root (`C:\Users\monus\OneDrive\Desktop\labmesh`).
- Observe the real output and compare it against the expected result.
- Record **Pass**, **Fail**, or **Blocked** in the sign-off table at the end of this document.
- Leave all review fields blank until you personally run the tests.

---

## Sequential Testing Steps

### Step 1: Check Local Prerequisites

**Purpose:** Verify that required runtimes and tools are installed and meet version baselines.

```powershell
node -v
npm -v
docker -v
docker compose version
```

- **Expected Result:**
  - `node`: `v24.x` (verified baseline: `v24.14.0`).
  - `npm`: `10.x` or `11.x` (verified baseline: `11.6.0`).
  - `docker`: Docker version 20.10+ (verified baseline: `29.9.3`).
  - `docker compose`: v2.20+ (verified baseline: `v5.7.0`).

---

### Step 2: Confirm Local Environment & Safe Host Port Configuration

**Purpose:** Ensure `.env` is initialized and inspect the configured MongoDB host port without printing connection secrets or file contents.

```powershell
# Copy the example file if .env does not already exist
if (-not (Test-Path .env)) { Copy-Item .env.example .env }

# Inspect configured host port safely without printing .env secrets
Select-String -Path .env -Pattern "^MONGO_HOST_PORT=" | ForEach-Object { $_.Line }
```

> [!NOTE]
> If a local MongoDB instance is already running on port `27017` on your host workstation, `.env` must set `MONGO_HOST_PORT=27018`. Inside Docker Compose, service networking uses `mongodb:27017` directly.

- **Expected Result:** Displays `MONGO_HOST_PORT=27018` (or `27017` if your local port 27017 is free).

---

### Step 3: Start the Compose Stack

**Purpose:** Build the Auth Service image and launch MongoDB, the replica-set initializer, and the Auth Service container.

```powershell
docker compose up -d --build
```

- **Expected Result:**
  - `labmesh-mongodb-1` starts and passes healthcheck (`healthy`).
  - `labmesh-mongodb-init-1` starts, initiates `rs0`, and exits (`Exited (0)`).
  - `labmesh-auth-service-1` starts and remains running (`Up`).

---

### Step 4: Check Container & Replica-Set Readiness

**Purpose:** Confirm that containers are running and that the single-node replica set (`rs0`) initialized successfully.

```powershell
# Check container status
docker compose ps

# Check mongodb initialization logs
docker compose logs mongodb-init

# Check auth-service startup logs
docker compose logs auth-service
```

- **Expected Result:**
  - `docker compose ps` shows `labmesh-mongodb-1` as `Up ... (healthy)` and `labmesh-auth-service-1` as `Up`.
  - `mongodb-init` logs show `Initiating single-node replica set rs0...` and `{"ok":1}` or `already initiated`.
  - `auth-service` logs show `{"event":"server_started","port":3000}` and `{"event":"db_connected","msg":"MongoDB connection established"}`.

---

### Step 5: Verify Health Endpoints (Live, Ready, and 404)

**Purpose:** Verify that `/health/live` returns HTTP 200 without DB queries, `/health/ready` returns HTTP 200 with DB connectivity, and unknown routes return structured 404 errors.

```powershell
# Call liveness probe
Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/live"

# Call readiness probe
Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/ready"

# Test unknown route error handling (Expected: 404 Not Found)
try {
  Invoke-RestMethod -Uri "http://127.0.0.1:3000/non-existent-endpoint"
} catch {
  Write-Host "Status Code:" $_.Exception.Response.StatusCode.value__
  Write-Host "Response Body:" $_.ErrorDetails.Message
}
```

- **Expected Result:**
  - `/health/live`: HTTP `200`, JSON with `status: "ok"`, `service: "auth-service"`, and `uptimeSeconds`.
  - `/health/ready`: HTTP `200`, JSON with `status: "ok"`, `service: "auth-service"`, and `database: "connected"`.
  - Unknown route: HTTP `404`, JSON: `{"error":{"code":"NOT_FOUND","message":"Route GET /non-existent-endpoint not found"}}`.

---

### Step 6: Run Linting, Formatting, and Automated Tests

**Purpose:** Confirm that code conforms to ESLint/Prettier and all automated tests (including connection retry and target validation tests) pass.

```powershell
# Code linting
npm run lint

# Code formatting
npm run format:check

# Automated unit and integration tests
npm test
```

- **Expected Result:**
  - `npm run lint`: Exits with code `0`, 0 errors, 0 warnings.
  - `npm run format:check`: Exits with code `0`, `All matched files use Prettier code style!`.
  - `npm test`: Exits with code `0`, all 25 tests pass (16 in Auth Service, 9 target validation tests).

---

### Step 7: Verify Compose MongoDB Container & Run Multi-Document Transaction Check

**Purpose:** Verify that the LabMesh Compose MongoDB container is running and publishing the configured port, then verify that the replica set provides ACID multi-document transaction support in dedicated test database `labmesh_tx_verify`.

> [!IMPORTANT]
> Checking a hostname, port, database name, and replica-set name does not by itself prove which MongoDB instance is running there. Always verify that the **LabMesh Compose MongoDB container** is running and publishing the configured port before executing the transaction check.

```powershell
# 1. Verify that the LabMesh Compose MongoDB container is running and publishing the expected port
docker compose ps mongodb

# 2. Run the multi-document transaction verification check
npm run test:transactions
```

- **Target Validation Rules Enforced by Script:**
  1. Requires an explicit, valid `MONGO_HOST_PORT` configured in `.env` (no silent default fallback).
  2. Target host must be a local loopback address (`127.0.0.1`, `localhost`, or `::1`).
  3. Target database must be exactly `labmesh_tx_verify`.
  4. If `TRANSACTION_VERIFY_MONGODB_URI` is provided, it must match loopback, the configured port, and `labmesh_tx_verify`; any conflict fails before connecting.
  5. Completely ignores application `MONGODB_URI`.
  6. Confirms replica set membership (`rs0`) before writing.

- **Expected Result:**
  - `docker compose ps mongodb`: Shows `labmesh-mongodb-1` as `Up ... (healthy)` with port mapping `127.0.0.1:<MONGO_HOST_PORT>->27017/tcp`.
  - Script logs target host and database (`Target Host: 127.0.0.1:<port>`, `Target Database: labmesh_tx_verify`) without printing credentials or full URIs.
  - Confirms replica set membership (`rs0`).
  - Test 1 (Commit): Inserts 2 documents inside a transaction, commits, verifies both exist (`PASS`).
  - Test 2 (Abort): Inserts 2 documents inside a transaction, aborts, verifies neither exists (`PASS`).
  - Deletes only the committed documents from this run; preserves database and collections.
  - Exits with code `0`: `SUCCESS: All multi-document transaction checks passed.`.

---

### Step 8: Recovery Scenario A — Disconnection After Successful Start

**Purpose:** Verify that when MongoDB becomes unavailable after a successful connection, liveness remains 200 while readiness drops to 503.

```powershell
# Stop MongoDB container
docker compose stop mongodb

Start-Sleep -Seconds 2

# Verify liveness still responds with 200 OK
Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/live"

# Verify readiness returns 503 Service Unavailable
try {
  Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/ready"
} catch {
  Write-Host "HTTP Status:" $_.Exception.Response.StatusCode.value__
  Write-Host "Response Body:" $_.ErrorDetails.Message
}
```

- **Expected Result:**
  - `/health/live`: HTTP `200` with `status: "ok"`.
  - `/health/ready`: HTTP `503 Service Unavailable`, JSON: `{"status":"unavailable","service":"auth-service","database":"disconnected","reason":"Database is not connected",...}`.

---

### Step 9: Recovery Scenario A — Reconnection After Outage

**Purpose:** Confirm that restarting MongoDB restores readiness to 200 via driver auto-reconnect without restarting the service.

```powershell
# Restart MongoDB container
docker compose start mongodb

# Bounded polling loop (waits up to 20 seconds for readiness recovery)
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$recovered = $false
while ($sw.Elapsed.TotalSeconds -lt 20) {
  Start-Sleep -Seconds 2
  try {
    $res = Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/ready"
    if ($res.status -eq "ok") { $recovered = $true; break }
  } catch {}
}

Write-Host "Readiness recovered:" $recovered "in" $sw.Elapsed.TotalSeconds "seconds"
Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/ready"
```

- **Expected Result:**
  - `Readiness recovered: True` within 5–10 seconds.
  - `/health/ready`: HTTP `200` with `status: "ok"` and `database: "connected"`.

---

### Step 10: Recovery Scenario B — Startup While MongoDB is Unavailable

**Purpose:** Verify that starting Auth Service while MongoDB is down keeps the HTTP server live, enters a bounded retry loop, and returns readiness 503.

```powershell
# Stop MongoDB
docker compose stop mongodb

# Recreate Auth Service container without MongoDB running
docker compose up -d --no-deps --force-recreate auth-service

# The initial connection timeout is 5 seconds (MONGODB_CONNECT_TIMEOUT_MS=5000).
# Wait at least 7 seconds so the initial connection attempt completes its timeout and logs the retry schedule:
Start-Sleep -Seconds 7

# Check container logs to verify initial connection failure and retry scheduling
docker compose logs --tail 10 auth-service

# Verify liveness is 200 OK
Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/live"

# Verify readiness is 503 Service Unavailable
try {
  Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/ready"
} catch {
  Write-Host "HTTP Status:" $_.Exception.Response.StatusCode.value__
  Write-Host "Response Body:" $_.ErrorDetails.Message
}
```

- **Expected Result:**
  - `auth-service` logs show `{"event":"server_started","port":3000}`.
  - Initial connection times out after 5000ms: `db_connection_attempt_failed (attempt 1)`.
  - Log shows `{"event":"db_retry_scheduled","nextAttempt":2,"retryIntervalMs":5000}`.
  - `/health/live`: HTTP `200` with `status: "ok"`.
  - `/health/ready`: HTTP `503 Service Unavailable`.

---

### Step 11: Recovery Scenario B — Recovery Without Restart & Clean Shutdown

**Purpose:** Confirm that when MongoDB starts, the background retry loop establishes the connection without restarting Auth Service, and that graceful shutdown cleanly terminates retry timers.

```powershell
# Start MongoDB container
docker compose start mongodb

# Bounded polling loop for readiness recovery without restarting auth-service
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$recovered = $false
while ($sw.Elapsed.TotalSeconds -lt 25) {
  Start-Sleep -Seconds 2
  try {
    $res = Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/ready"
    if ($res.status -eq "ok") { $recovered = $true; break }
  } catch {}
}

Write-Host "Readiness recovered without restart:" $recovered "in" $sw.Elapsed.TotalSeconds "seconds"
Invoke-RestMethod -Uri "http://127.0.0.1:3000/health/ready"

# Verify graceful shutdown does not leave retry activity running
docker compose stop auth-service
docker compose logs --tail 8 auth-service

# Restart auth-service to restore healthy stack
docker compose start auth-service
```

- **Expected Result:**
  - `Readiness recovered without restart: True` within 10 seconds.
  - Logs show `{"event":"db_connecting","attempt":2}` followed by `{"event":"db_connected"}`.
  - Shutdown logs show `{"event":"shutdown_initiated","signal":"SIGTERM"}`, `{"event":"http_server_closed"}`, `{"event":"db_disconnected","msg":"MongoDB connection closed gracefully"}`, and `{"event":"shutdown_complete"}`.
  - No orphaned timers or unhandled exceptions.

---

### Step 12: Stop the Stack Preserving Database Volume

**Purpose:** Stop development containers without destroying the persistent MongoDB named volume.

```powershell
docker compose stop
```

or

```powershell
docker compose down
```

> [!WARNING]
> Do NOT use `docker compose down -v`. The `-v` flag deletes named volumes and will destroy all persisted data.

- **Expected Result:** Containers stop cleanly. Volume `labmesh_mongodb_data` remains preserved.

---

## Reviewer Sign-Off Table

| Step # | Test Objective                                                                   | Status (`Pass` / `Fail` / `Blocked`) | Notes | Date |
| :----- | :------------------------------------------------------------------------------- | :----------------------------------- | :---- | :--- |
| **1**  | Prerequisites version check                                                      | _Pending_                            |       |      |
| **2**  | Local `.env` configuration & port check                                          | _Pending_                            |       |      |
| **3**  | Docker Compose startup                                                           | _Pending_                            |       |      |
| **4**  | Replica-set readiness check                                                      | _Pending_                            |       |      |
| **5**  | Liveness, Readiness & 404 endpoints                                              | _Pending_                            |       |      |
| **6**  | Linting, formatting & 25 automated tests                                         | _Pending_                            |       |      |
| **7**  | Compose MongoDB verification & multi-document transaction check (commit & abort) | _Pending_                            |       |      |
| **8**  | Scenario A: DB disconnect (Liveness=200, Readiness=503)                          | _Pending_                            |       |      |
| **9**  | Scenario A: DB reconnect (Readiness=200 via driver)                              | _Pending_                            |       |      |
| **10** | Scenario B: Startup with DB down (Liveness=200, Readiness=503)                   | _Pending_                            |       |      |
| **11** | Scenario B: DB startup & recovery without restart + clean shutdown               | _Pending_                            |       |      |
| **12** | Safe stop without volume deletion                                                | _Pending_                            |       |      |

---

## Final Review Decision

- [ ] **Phase 1 Approved** (All steps passed; ready for Phase 2)
- [ ] **Changes Requested** (Issues found in tests)
- [ ] **Blocked** (Environment or architecture impediment)

_Reviewer Signature / Handle:_ ___________________________  
_Date:_ ___________________________
