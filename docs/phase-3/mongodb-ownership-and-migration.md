# Phase 3: MongoDB Ownership, Least-Privilege Users, and Migration

> **Status:** Existing-volume migration and fresh-volume Compose bootstrap verified. The disposable test project, containers, network, and volume were removed after success.
> **Scope:** Logical database isolation, per-service credentials, replica-set authentication requirements, and safe migration of the existing `labmesh_mongodb_data` volume.

---

## 1. Service-to-Database and User-to-Database Mapping

The seven business services share a single local MongoDB replica set (`rs0`) with strict logical database isolation and least-privilege `readWrite` users scoped exclusively to their own database.

| Service                | Logical Database        | Application User            | Role & Scope                           | Execution Worker? |
| :--------------------- | :---------------------- | :-------------------------- | :------------------------------------- | :---------------- |
| `auth-service`         | `labmesh_auth`          | `labmesh_auth_user`         | `readWrite` on `labmesh_auth`          | No                |
| `request-service`      | `labmesh_requests`      | `labmesh_request_user`      | `readWrite` on `labmesh_requests`      | No                |
| `resource-service`     | `labmesh_resources`     | `labmesh_resource_user`     | `readWrite` on `labmesh_resources`     | No                |
| `scheduler-service`    | `labmesh_scheduler`     | `labmesh_scheduler_user`    | `readWrite` on `labmesh_scheduler`     | No                |
| `job-service`          | `labmesh_jobs`          | `labmesh_job_user`          | `readWrite` on `labmesh_jobs`          | No                |
| `notification-service` | `labmesh_notifications` | `labmesh_notification_user` | `readWrite` on `labmesh_notifications` | No                |
| `audit-service`        | `labmesh_audit`         | `labmesh_audit_user`        | `readWrite` on `labmesh_audit`         | No                |

> **Worker Exclusion:** `workers/execution-worker` is a separate execution layer and has **no** MongoDB database, **no** Mongoose dependency, **no** database user, and **no** model.

---

## 2. MongoDB Replica-Set Authentication Requirements

Because LabMesh runs MongoDB as a replica set (`--replSet rs0`) to support multi-document ACID transactions, enabling access control (`--auth`) requires **internal replica-set member authentication** via a shared keyfile (`--keyFile`):

1. Generate a local keyfile (never commit to Git; ignored via `.gitignore`):
   ```powershell
   New-Item -ItemType Directory -Force -Path infra/mongodb | Out-Null
   $bytes = New-Object byte[] 756
   [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
   [Convert]::ToBase64String($bytes) | Out-File -Encoding ascii -NoNewline infra/mongodb/keyfile
   ```
2. For the existing Docker volume on Windows, copy the generated keyfile into the persistent `mongodb_data` volume at `/data/db/keyfile` while the current MongoDB container is running. Set ownership to `mongodb:mongodb` and mode `400`, then verify that the `mongodb` user can read it. This avoids relying on Windows bind-mount permissions. The user confirmed `400 999:999` and a successful read check.

---

## 3. Fresh-Installation Initialization Procedure (Compose Test Verified)

The `compose.auth.yaml` overlay runs `scripts/mongodb/bootstrap-authenticated-replica.js` in `mongodb-init`. It checks required credentials and authenticates as root, initiates `rs0` only when the server reports `NotYetInitialized`, waits for a primary, then runs the idempotent seven-user initializer. On an existing `rs0` it leaves the replica-set configuration intact and rechecks the users. The keyfile must already exist in the target volume with owner `mongodb` and mode `400` before starting MongoDB. Both paths were verified: the existing-volume bootstrap rerun skipped all seven users, and the disposable fresh-volume Compose bootstrap created all seven.

A disposable container with a separate fresh volume was tested manually, with a readable keyfile and distinct disposable credentials. The root user authenticated, `rs0` elected a primary, and the initializer created all seven scoped `readWrite` users. An unauthenticated `listCollections` was denied; every service user could list only its own database. The disposable container and volume were removed after the successful test. This confirms the underlying manual initialization steps, not the new Compose automation.

1. Generate `infra/mongodb/keyfile` and configure non-default passwords in local `.env` (never committed):
   - `MONGO_INITDB_ROOT_USERNAME` / `MONGO_INITDB_ROOT_PASSWORD`
   - `MONGO_AUTH_PASSWORD`, `MONGO_REQUEST_PASSWORD`, `MONGO_RESOURCE_PASSWORD`, `MONGO_SCHEDULER_PASSWORD`, `MONGO_JOB_PASSWORD`, `MONGO_NOTIFICATION_PASSWORD`, `MONGO_AUDIT_PASSWORD`
2. Start `mongodb` with `--replSet rs0 --bind_ip_all --keyFile /data/db/keyfile` after placing the keyfile in the volume with owner `mongodb` and mode `400`.
3. Start with `docker compose -f compose.yaml -f compose.auth.yaml up -d`. The `mongodb-init` service initiates `rs0` if needed and loads the idempotent user initializer. The isolated Compose integration test confirmed both its exit status and the seven users' scoped access.

Run the isolated Compose integration check from the repository root while the live stack is running:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\mongodb\verify-fresh-compose.ps1
```

The script generates disposable credentials and a keyfile, starts a separate Compose project with its own labeled volume and randomly selected localhost port, checks the initializer's exit status, verifies admin and service-user isolation, and removes the disposable project and volume on success. In the verified run, `mongodb-init` initiated `rs0`, created the seven users, all nine access checks passed, and cleanup finished successfully. It leaves the disposable project and volume for inspection if a check fails. It does not replace or remove `labmesh_mongodb_data`.

---

## 4. Existing-Volume Migration Procedure (`labmesh_mongodb_data`)

> [!CAUTION]
> **Do not run `docker compose down -v` or delete `labmesh_mongodb_data`.**
> In `mongo:7.0.14`, `MONGO_INITDB_ROOT_USERNAME` and `MONGO_INITDB_ROOT_PASSWORD` are **ignored** when `/data/db` already contains data. Switching on `--auth` before creating the admin and service users will lock out `auth-service` and administrative access.

### Existing-Volume Migration Checkpoints

1. **Backup and preflight (completed by user):** `labmesh-mongodb-1` was healthy on localhost port `27018`. A full `mongodump --oplog --gzip --archive` was saved outside the repository at `C:\Users\monus\LabMeshBackups\labmesh-pre-auth-20261201-230527.archive.gz`. The copied archive's SHA-256 matched the container file, and `mongorestore --dryRun` exited `0`. A dry run is not a full restore rehearsal.
2. **Admin and service users (completed by user):** The admin user `labmesh_admin` was created on `admin` with the `root` role. The seven service users were created in their owning databases by `scripts/mongodb/init-databases-and-users.js`. All seven generated service passwords authenticated successfully. The values are in the local, ignored `.env` file; the disposable test credentials were not reused.
3. **Keyfile (completed by user):** The generated `infra/mongodb/keyfile` is ignored by Git. A copy at `/data/db/keyfile` inside the existing persistent volume is owned by `mongodb` (`999:999`) with mode `400`, and the `mongodb` user can read it.
4. **Authenticated configuration (applied to existing volume):** `compose.auth.yaml` enables `--keyFile /data/db/keyfile`, adds authenticated MongoDB health checks and an authenticated, idempotent replica-set and user bootstrap, and supplies Auth Service with `labmesh_auth_user` credentials. Plain `docker compose up` continues to use the unauthenticated base configuration. The combined configuration parsed successfully and retained the same database volume and published host ports. An isolated rerun of the new bootstrap against the live stack returned `rs0 already initialized`, skipped all seven users, and exited `0`.
5. **Cutover (completed by user):** `docker compose -f compose.yaml -f compose.auth.yaml up -d` exited `0`; MongoDB became healthy and `mongodb-init` exited successfully. The first immediate readiness request hit Auth Service during startup and closed the connection; a subsequent request returned `status=ok` and `database=connected`. Liveness also returned `status=ok`.
6. **Post-cutover access verification (passed):** `node scripts/mongodb/verify-auth.mjs` exited `0`. An unauthenticated `listCollections` was rejected; the admin account authenticated with the `root` role; each of the seven service users listed its own database and was denied a different service database. These checks are read-only and do not validate business CRUD behavior.

If the authenticated stack does not become healthy, restore the prior Compose configuration without removing the volume: `docker compose -f compose.yaml up -d`. Inspect logs and the preserved backup before trying the cutover again.
