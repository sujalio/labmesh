# Phase 3B1: Disposable Test Guide for Service User Initialization

> **Scope:** Test [scripts/mongodb/init-databases-and-users.js](file:///c:/Users/monus/OneDrive/Desktop/labmesh/scripts/mongodb/init-databases-and-users.js) against a **disposable** MongoDB container only.
> **Do NOT** target `labmesh-mongodb-1`, `labmesh_mongodb_data`, or host port `27018`. Existing-volume migration belongs to a later checkpoint (unverified draft in [mongodb-ownership-and-migration.md](file:///c:/Users/monus/OneDrive/Desktop/labmesh/docs/phase-3/mongodb-ownership-and-migration.md)).

---

## 1. Start Disposable Test Container & Copy Script

Start an ephemeral `mongo:7.0.14` container with `--rm` (no persistent volume) on isolated port `127.0.0.1:27029`, wait for it to accept connections, and copy the initialization script into `/tmp/init-databases-and-users.js`:

```powershell
$env:TEST_ADMIN_USER = "test_admin"
$env:TEST_ADMIN_PW = "TestAdminPass_DisposableOnly"

docker run -d --rm --name labmesh-mongo-3b1-test -p 127.0.0.1:27029:27017 `
  -e MONGO_INITDB_ROOT_USERNAME=$env:TEST_ADMIN_USER `
  -e MONGO_INITDB_ROOT_PASSWORD=$env:TEST_ADMIN_PW `
  mongo:7.0.14
if ($LASTEXITCODE -ne 0) { throw "Failed to start disposable container" }

# Wait for mongod to be ready
for ($i = 0; $i -lt 15; $i++) {
  docker exec labmesh-mongo-3b1-test mongosh --quiet --eval "db.adminCommand('ping').ok" | Out-Null
  if ($LASTEXITCODE -eq 0) { break }
  Start-Sleep -Seconds 1
}

docker cp scripts/mongodb/init-databases-and-users.js labmesh-mongo-3b1-test:/tmp/init-databases-and-users.js
if ($LASTEXITCODE -ne 0) { throw "Failed to copy init script into disposable container" }
```

---

## 2. Test Case 1 — Missing or Placeholder Password Rejection

Set one variable to a placeholder (`CHANGE_ME`) and leave others unset, then run `mongosh --file`:

```powershell
$env:MONGO_AUTH_PASSWORD = "CHANGE_ME"

docker exec -e TEST_ADMIN_USER -e TEST_ADMIN_PW -e MONGO_AUTH_PASSWORD `
  labmesh-mongo-3b1-test `
  sh -c 'mongosh -u "$TEST_ADMIN_USER" -p "$TEST_ADMIN_PW" --authenticationDatabase admin --quiet --file /tmp/init-databases-and-users.js'
Write-Host "Test 1 Exit Code:" $LASTEXITCODE
```

- **Expected Result:** Fails before creating any user (`LASTEXITCODE` is non-zero, e.g., `1`), reporting `Password validation failed` for `MONGO_AUTH_PASSWORD (placeholder value rejected)` and the six missing variables, with no password values printed.

---

## 3. Test Case 2 — First Valid Run (Create All Seven Users)

Supply non-placeholder disposable passwords in your PowerShell session (never commit these) and run the script:

```powershell
$env:MONGO_AUTH_PASSWORD = "disp_auth_pw_3b1"
$env:MONGO_REQUEST_PASSWORD = "disp_req_pw_3b1"
$env:MONGO_RESOURCE_PASSWORD = "disp_res_pw_3b1"
$env:MONGO_SCHEDULER_PASSWORD = "disp_sched_pw_3b1"
$env:MONGO_JOB_PASSWORD = "disp_job_pw_3b1"
$env:MONGO_NOTIFICATION_PASSWORD = "disp_notif_pw_3b1"
$env:MONGO_AUDIT_PASSWORD = "disp_audit_pw_3b1"

docker exec `
  -e TEST_ADMIN_USER -e TEST_ADMIN_PW `
  -e MONGO_AUTH_PASSWORD -e MONGO_REQUEST_PASSWORD -e MONGO_RESOURCE_PASSWORD `
  -e MONGO_SCHEDULER_PASSWORD -e MONGO_JOB_PASSWORD -e MONGO_NOTIFICATION_PASSWORD -e MONGO_AUDIT_PASSWORD `
  labmesh-mongo-3b1-test `
  sh -c 'mongosh -u "$TEST_ADMIN_USER" -p "$TEST_ADMIN_PW" --authenticationDatabase admin --quiet --file /tmp/init-databases-and-users.js'
if ($LASTEXITCODE -ne 0) { throw "First valid run failed with exit code $LASTEXITCODE" }
```

- **Expected Result:** Exits `0` and prints `[init] Created user '...' on '...' (role: readWrite).` for all 7 mapped users (`labmesh_auth_user` through `labmesh_audit_user`).

---

## 4. Test Case 3 — Inspect Each User's Roles

Verify that each of the seven users exists in its own database with **only** `[{ role: 'readWrite', db: '<own_db>' }]`:

```powershell
docker exec -e TEST_ADMIN_USER -e TEST_ADMIN_PW labmesh-mongo-3b1-test sh -c @'
mongosh -u "$TEST_ADMIN_USER" -p "$TEST_ADMIN_PW" --authenticationDatabase admin --quiet --eval "
const pairs = [
  ['labmesh_auth', 'labmesh_auth_user'],
  ['labmesh_requests', 'labmesh_request_user'],
  ['labmesh_resources', 'labmesh_resource_user'],
  ['labmesh_scheduler', 'labmesh_scheduler_user'],
  ['labmesh_jobs', 'labmesh_job_user'],
  ['labmesh_notifications', 'labmesh_notification_user'],
  ['labmesh_audit', 'labmesh_audit_user']
];
for (const [d, u] of pairs) {
  const info = db.getSiblingDB(d).getUser(u);
  print(u + '@' + d + ' => ' + JSON.stringify(info ? info.roles : null));
}
"
'@
if ($LASTEXITCODE -ne 0) { throw "Role inspection failed with exit code $LASTEXITCODE" }
```

- **Expected Result:** Exits `0`; each line shows `[{"role":"readWrite","db":"<own_db>"}]` and no cross-database or admin roles.

---

## 5. Test Case 4 — Repeat Run (Idempotent Skip, No Password Rotation)

Run the script a second time with the same (or different) non-placeholder session passwords:

```powershell
docker exec `
  -e TEST_ADMIN_USER -e TEST_ADMIN_PW `
  -e MONGO_AUTH_PASSWORD -e MONGO_REQUEST_PASSWORD -e MONGO_RESOURCE_PASSWORD `
  -e MONGO_SCHEDULER_PASSWORD -e MONGO_JOB_PASSWORD -e MONGO_NOTIFICATION_PASSWORD -e MONGO_AUDIT_PASSWORD `
  labmesh-mongo-3b1-test `
  sh -c 'mongosh -u "$TEST_ADMIN_USER" -p "$TEST_ADMIN_PW" --authenticationDatabase admin --quiet --file /tmp/init-databases-and-users.js'
if ($LASTEXITCODE -ne 0) { throw "Repeat run failed with exit code $LASTEXITCODE" }
```

- **Expected Result:** Exits `0`; prints `already exists with expected role (readWrite); skipping.` for all 7 users and does **not** call `updateUser` or rotate passwords.

---

## 6. Test Case 5 — Role Conflict Abort (Fresh Disposable State)

Reset only the disposable container (remove `labmesh-mongo-3b1-test` and start a fresh disposable container), seed a conflicting role (`read` instead of `readWrite`) on `labmesh_auth_user@labmesh_auth`, and run the initializer:

```powershell
docker rm -f labmesh-mongo-3b1-test | Out-Null

docker run -d --rm --name labmesh-mongo-3b1-test -p 127.0.0.1:27029:27017 `
  -e MONGO_INITDB_ROOT_USERNAME=$env:TEST_ADMIN_USER `
  -e MONGO_INITDB_ROOT_PASSWORD=$env:TEST_ADMIN_PW `
  mongo:7.0.14
if ($LASTEXITCODE -ne 0) { throw "Failed to start fresh disposable container" }

for ($i = 0; $i -lt 15; $i++) {
  docker exec labmesh-mongo-3b1-test mongosh --quiet --eval "db.adminCommand('ping').ok" | Out-Null
  if ($LASTEXITCODE -eq 0) { break }
  Start-Sleep -Seconds 1
}

docker cp scripts/mongodb/init-databases-and-users.js labmesh-mongo-3b1-test:/tmp/init-databases-and-users.js

# Seed conflicting role for one user
docker exec -e TEST_ADMIN_USER -e TEST_ADMIN_PW labmesh-mongo-3b1-test sh -c @'
mongosh -u "$TEST_ADMIN_USER" -p "$TEST_ADMIN_PW" --authenticationDatabase admin --quiet --eval "
db.getSiblingDB('labmesh_auth').createUser({
  user: 'labmesh_auth_user',
  pwd: 'conflict_test_pw',
  roles: [{ role: 'read', db: 'labmesh_auth' }]
});
"
'@

# Run initializer (must abort before creating any missing users)
docker exec `
  -e TEST_ADMIN_USER -e TEST_ADMIN_PW `
  -e MONGO_AUTH_PASSWORD -e MONGO_REQUEST_PASSWORD -e MONGO_RESOURCE_PASSWORD `
  -e MONGO_SCHEDULER_PASSWORD -e MONGO_JOB_PASSWORD -e MONGO_NOTIFICATION_PASSWORD -e MONGO_AUDIT_PASSWORD `
  labmesh-mongo-3b1-test `
  sh -c 'mongosh -u "$TEST_ADMIN_USER" -p "$TEST_ADMIN_PW" --authenticationDatabase admin --quiet --file /tmp/init-databases-and-users.js'
Write-Host "Conflict Run Exit Code:" $LASTEXITCODE

# Confirm missing users were NOT created
docker exec -e TEST_ADMIN_USER -e TEST_ADMIN_PW labmesh-mongo-3b1-test sh -c @'
mongosh -u "$TEST_ADMIN_USER" -p "$TEST_ADMIN_PW" --authenticationDatabase admin --quiet --eval "
print('labmesh_request_user:', db.getSiblingDB('labmesh_requests').getUser('labmesh_request_user'));
"
'@
```

- **Expected Result:**
  - Initializer exits with a non-zero exit code (`1`), printing `Role conflict detected during preflight (aborting before creating any users):` for `labmesh_auth_user@labmesh_auth`.
  - Verification prints `labmesh_request_user: null` (confirming no missing mapped users were created).

---

## 7. Cleanup

Remove only the disposable container and clear the test environment variables from your PowerShell session:

```powershell
docker rm -f labmesh-mongo-3b1-test
if ($LASTEXITCODE -ne 0) { throw "Failed to remove disposable container" }

Remove-Item Env:TEST_ADMIN_USER, Env:TEST_ADMIN_PW, `
  Env:MONGO_AUTH_PASSWORD, Env:MONGO_REQUEST_PASSWORD, Env:MONGO_RESOURCE_PASSWORD, `
  Env:MONGO_SCHEDULER_PASSWORD, Env:MONGO_JOB_PASSWORD, Env:MONGO_NOTIFICATION_PASSWORD, `
  Env:MONGO_AUDIT_PASSWORD -ErrorAction SilentlyContinue
```
