# Runbook

## Production deploy

1. Set required secrets/env:
   - `SESSION_SECRET`
   - `APP_BASE_URL`
   - `DB_PROVIDER`
   - PostgreSQL connection via `DATABASE_URL` or full `POSTGRES_*`
   - `REDIS_URL` for Redis-backed sessions, or explicit `SESSION_ALLOW_MEMORY_FALLBACK=false|true`
   - `SMTP_*` / `EMAIL_FROM` if registration or password reset is enabled
2. Inspect active region jobs and pending migrations. Before upgrading from 0.9.2, create and verify a protected database backup as well as configuration and previous-image references. Allow active jobs to finish before the coordinated application cutover; keep the recovery task from starting a competing Compose operation.
3. Pull the exact release image: `docker pull streletskiy/archimap:<version>`. Set `ARCHIMAP_IMAGE=streletskiy/archimap:<version>` in the environment (or `.env` used by Compose), preserving other settings, and validate with `docker compose config --quiet`.
4. Stop the old application writers and update both application services to the same image:
   - `docker compose stop archimap sync-worker`
   - `docker compose up -d --no-deps --no-build --pull never sync-worker archimap`
   - Both services use `ARCHIMAP_IMAGE`; updating only the web service leaves regional jobs running the previous import/build code.
   - Keep the PostgreSQL, Redis, Planetiler and osm2pgsql containers and their volumes unchanged.
   - `docker-compose.yml` sets `pull_policy: never` for the app service, so Compose will not auto-pull the image for you at this step.
   - Pending PostgreSQL migrations are applied automatically by the app container during startup.
   - Do not bind-mount local `./db` over `/app/db`; the image already contains the migration SQL.
5. Validate:
   - `/readyz`
   - `/healthz`
   - `/api/version`
   - `/api/contours-status`
   - `/metrics` only when `METRICS_ENABLED=true`
   - The web and sync-worker image IDs match the selected release; the worker health check succeeds.
   - Restore the recovery task's previous enabled state after the cutover, including on failure.

### Upgrading to 0.10.0

Migrations 035–042 install durable search/tag and tile invalidation tracking and regional source replication metadata. Migrations 036 and 039 scan existing canonical tags to initialize/reconcile the tag dictionary; allow startup time appropriate to the data volume. The application rebuilds search projection version 2 in the background, keeping the previous projection available until the new one is ready. Verify `public.search_index_state.projection_version = 2` before evaluating the expanded search behavior or starting a large refresh batch.

Existing regional sources have no reusable cache/replication anchor, and old map archives have no compatible stable-ID publication signature. Their first refresh therefore uses a complete source download and map build. Later updates can reuse the source, consume replication diffs and replace only changed tiles. Preserve enough free space for the persistent compressed source cache, temporary import/build files and a new archive beside the current publication.

Migration 036 changes `building_search_source.search_tsv` from a generated column to an explicitly maintained projection. The 0.9.2 search writers omit that column, so an image-only rollback would leave new or updated search vectors missing or stale. A rollback requires a tested search-schema compatibility procedure or a deliberately chosen database recovery point. Do not automatically restore an older database over newer user writes, and do not claim that retaining the old image alone provides a complete rollback.

### Upgrading to 0.10.3

Apply the `tile-inputs` volume and sync-worker environment setting from `docker-compose.yml`. Recreate the Planetiler service with its current image so it sees the read-only input mount, then start the sync worker and web service with the new Archimap image. Keep the published archive directory on the existing data mount. The regional build signature changes, so each archive receives one full rebuild on its next refresh.

## Windows startup and recovery

The NODE-H1 deployment uses the `Archimap Startup and Recovery` scheduled task.
It runs as SYSTEM at Windows startup and every five minutes, with five one-minute
retries if Docker or the application is not ready. The task executes
`C:\ProgramData\Archimap\ensure-started.ps1` and records failures in `startup.log`
in the same directory. Docker itself must have its own boot startup configured.

The recovery script starts the existing Compose project without building or pulling
images and checks `/readyz`. All six containers use `restart: unless-stopped`.
For planned downtime, disable the scheduled task before stopping the stack, then
enable it again afterwards. Inspect `Get-ScheduledTaskInfo -TaskName 'Archimap Startup and Recovery'` and verify `LastTaskResult` is zero after a manual task run.

## Automated Docker releases

Pushing an `X.Y.Z` Git tag starts `.github/workflows/docker-release.yml`. Wait for it to
publish and verify `streletskiy/archimap:X.Y.Z` and `streletskiy/archimap:latest` for both
`linux/amd64` and `linux/arm64` before publishing the matching GitHub release.

## Redis and osm2pgsql image updates

These images keep their upstream application versions and apply Alpine package updates.
Push a tag such as `redis-7.4.12-r2` or `osm2pgsql-2.2.0-r2` on the verified commit
to publish the corresponding image. Redis targets amd64 and arm64. The osm2pgsql
image targets amd64, matching its upstream image.

Set `REDIS_IMAGE` or `OSM2PGSQL_IMAGE` to the verified digest reference and validate
the Compose configuration. Pull the new image before the maintenance window and
retain the old image for rollback. Recreate only the service being updated with
its existing volumes. For Redis, verify `redis-cli PING`, AOF status, and web
readiness. For osm2pgsql, wait for the region job queue to drain before changing
its container, then verify `osm2pgsql --version` and sync-worker readiness.

## PostgreSQL and Planetiler image updates

Push a tag such as `postgres-16.16-r1` or `planetiler-0.11.2-r1` on the verified
commit. The Compose image workflow publishes both amd64 and arm64. Use the
verified digest in `POSTGRES_IMAGE` or `PLANETILER_IMAGE`.

The PostgreSQL image keeps the existing PostgreSQL major, PostGIS extension
version and Debian base. Before switching it in production, take a verified
physical backup, start the candidate against an isolated copy, and check the
PostGIS extension and collation versions. Review the PostgreSQL minor release
notes for indexes that require rebuilding. Pause Archimap writers before
recreating `db-postgres` with its existing volume, then verify the database
and both Archimap services.

For Planetiler, wait for the region queue to drain, retain the previous image
and recreate `planetiler`. The image uses Java 25. Verify the regional tile
integration test against the candidate and check the published PMTiles after
the worker returns to service.

## Manual Docker release fallback

- Runtime base tag is derived from the `runtime-base` Dockerfile stage inputs, so changes to the runtime package set (including `aria2`) automatically produce a new registry tag.
- `scripts/release-docker.sh` and `scripts/release-docker.ps1` skip rebuilding `runtime-base` if that tag already exists in registry.
- Force rebuild only when needed:
  - Bash: `--force-runtime-base`
  - PowerShell: `-ForceRuntimeBase`

### How to run the Docker release scripts

1. Prerequisites:
   - `docker` is installed and running.
   - `docker buildx` is available.
   - Logged in to target registry (`docker login`).
2. Linux/macOS (Bash):
   - Minimal release:
     - `./scripts/release-docker.sh --version 1.2.3 --latest`
   - Custom image/platforms:
     - `./scripts/release-docker.sh --version 1.2.3 --image yourorg/archimap --platforms linux/amd64,linux/arm64`
   - Force runtime-base rebuild:
     - `./scripts/release-docker.sh --version 1.2.3 --force-runtime-base`
3. Windows (PowerShell):
   - Minimal release:
     - `./scripts/release-docker.ps1 -Version 1.2.3 -Latest`
   - Custom image/platforms:
     - `./scripts/release-docker.ps1 -Version 1.2.3 -Image yourorg/archimap -Platforms linux/amd64,linux/arm64`
   - Force runtime-base rebuild:
     - `./scripts/release-docker.ps1 -Version 1.2.3 -ForceRuntimeBase`
4. Optional cache control:
   - Bash: `--no-cache` or `--cache-ref yourorg/archimap:buildcache`
   - PowerShell: `-NoCache` or `-CacheRef yourorg/archimap:buildcache`
5. Deploy published version:
   - `docker pull <image>:<version>`
   - Update `archimap` and `sync-worker` together using the coordinated procedure above.

## Data refresh

1. Open `Admin -> Data`, select or create the target region in the modal editor, and update its settings there.
2. Run `Sync now` for the target region from the same modal or `npm run tiles:build -- --region-id=<id>`.
   - For a region that has already been synced once, wait for the upstream snapshot to load before using `Sync now`. If that snapshot shows the region as up to date upstream, the button stays disabled; otherwise manual and first-time syncs start downloading the PBF immediately.
   - Scheduled/background runs may still pause for an upstream freshness check when that check can prevent a redundant rerun.
   - While the PBF is downloading, the modal's current-status card shows the live stage progress and detail text, and the worker console prints the same download summaries.
3. Optional maintenance rebuild without re-import:
   - `node --import tsx scripts/sync-osm-region.ts --region-id=<id> --refresh-tiles` reuses the current archive or rebuilds the affected tiles when possible.
   - `node --import tsx scripts/sync-osm-region.ts --region-id=<id> --pmtiles-only` forces a full rebuild.
4. Verify PMTiles:
   - `curl -I -H "Range: bytes=0-1023" http://host/api/data/regions/<id>/pmtiles`
   - Expect `206`, `Accept-Ranges`, `Content-Range`.

## First master admin setup

1. Start the service in normal production mode (`NODE_ENV=production`).
2. Run one-time command in the app container:
   - `docker compose exec archimap node --import tsx scripts/create-master-admin.ts --email=admin@example.com --password=<strong-password>`
3. Sign in with created account and verify admin access to `/admin`.
4. Optionally rotate password immediately after first login.

## Common incidents

For the six-service deployment, resource budgets, metrics, backup verification and
history retention, see [Performance and reliability operations](dev/performance-reliability.md).

### Map tiles not loading

- Check region PMTiles file exists in `data/regions/`.
- Check `/api/data/regions/<id>/pmtiles` returns `200` or `206`.
- Check CSP `connect-src`/`worker-src` and browser console.

### Search degraded

- Validate FTS source/index integrity.
- Re-run sync/rebuild flow.
- Check `/metrics` when enabled and request logs for high latency spikes.

### PostgreSQL shared memory exhausted

- Symptoms:
  - `could not resize shared memory segment ... No space left on device`
  - `could not attach to dynamic shared area`
  - `parallel worker` exit messages in the Postgres log
- Usually triggered by a heavy spatial filter query, especially `POST /api/buildings/filter-matches`.
- In Docker Compose, raise the `db-postgres` `shm_size` value above the default `512m` if the workload still exhausts shared memory.
- For non-Compose deployments, increase the container or host `/dev/shm` allocation, or disable parallel workers for the affected query path.

### Auth appears broken in local docker

- Usually cookie dropped on non-HTTPS:
  - set `SESSION_COOKIE_SECURE=false` for local HTTP only.
- If Redis is intentionally absent in local Docker:
  - set `SESSION_ALLOW_MEMORY_FALLBACK=true`.

### Runtime mode and entrypoint

- Public HTTP runtime entrypoint is `server.sveltekit.ts`.
- `server.ts` is a thin backend entrypoint that creates and exports the internal app runtime.
- API/system routes are dispatched by `server.sveltekit.ts` to the internal runtime assembled by `ServerRuntime` in `src/lib/server/boot/server-runtime.boot.ts`.
- Runtime assembly is further split into `server-runtime.config.ts`, `server-runtime.middleware.ts`, and `server-runtime.routes.ts`.

### Region sync CLI fails immediately

- Check PostgreSQL/PostGIS connectivity (`DATABASE_URL`, `DB_PROVIDER=postgres`).
- Verify `aria2c` is available in the runtime image or `ARIA2_BIN` points to it.
- Managed sync does not silently downgrade to streamed fetch in production unless `REGION_SYNC_ALLOW_FETCH_FALLBACK=true` is set intentionally.
- Verify `osm2pgsql` is available in the container/runtime image.
- If the failure is in the archive build stage, verify `planetiler` / `PLANETILER_BIN`.
- Managed source replication uses native `osmium`, included in the release application image; verify `osmium --version` inside `archimap-sync-worker` when source preparation fails. Managed region sync does not depend on Python importer tooling, QuackOSM, DuckDB or `tippecanoe`.

### Region shows `Sync interrupted by process restart` while a sync is still alive

- Current managed sync workers keep a heartbeat on every owned `queued`/`running` run, so another runtime instance should no longer archive a live sync immediately.
- If you still see this after upgrading, look for an actual second app process/container pointing at the same DB or an old release still running without the heartbeat fix.
- Long-running orphaned sync jobs should now self-stop because the managed sync process watches its parent PID and the importer stage runs inside the same controlled process tree.
- If a stale-recovery `startup` retry was queued before the original run eventually reports `success`, the stale retry is now archived as superseded and cannot keep the region stuck in `queued`/`running` or overwrite the successful result later.
- Admin cancel now has a stale-state fallback: when the current runtime no longer owns the worker, it can still abandon `queued`/`running` runs whose DB heartbeat is already stale and repair a stuck region row that still says `queued`/`running` even though no active run remains.
- Region update/delete checks now block only on real active sync runs, not on a stale `last_sync_status` value left behind after an interrupted worker.

### Building selection in map UI

- Selection is atomic on first click: highlight + focus + modal open.
- Closing the building modal clears selection and highlight (`selectedBuilding=null`).
- Optional debug mode: set `MAP_SELECTION_ATOMIC_DEBUG=true`.
  - enables `[map-selection]` logs in browser console (dev/test),
  - exposes debug hook `document.body.dataset.selectedBuildingId`.
