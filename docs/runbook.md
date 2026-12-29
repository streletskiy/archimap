# Runbook

## Production deploy

For the first deployment of 0.11.0, complete the [database upgrade](#upgrading-to-0110) before the routine application steps below.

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
   - Keep PostgreSQL, Redis, osm2pgsql and their volumes unchanged. Check the [engine migration steps](#switching-the-pmtiles-engine) when upgrading from a stack with a Planetiler sidecar.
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

## Switching the PMTiles engine

The default stack runs Manby inside `sync-worker`. Keep the `tile-inputs` volume for export and scratch files. Keep `./data` mounted for the current publications and allow disk space for a new archive alongside each one being rebuilt.

1. Let active region jobs finish. Deploy the new Compose file and matching application images. Set `PMTILES_ENGINE=manby` in `.env` or leave the setting unset. Remove `planetiler` from `COMPOSE_PROFILES` while preserving other profiles. Validate with `docker compose config --quiet`.
2. Recreate the worker and web service. Check `docker compose exec sync-worker manby --version` and `/readyz`. An existing Planetiler container can remain running after a profile change. Once the new worker is healthy, stop the unused sidecar with `docker compose --profile planetiler stop planetiler`.
3. Keep the published region archives in place. The next sync or tile refresh of each region detects the changed signature and rebuilds that region in full. A restart alone does not queue the entire catalog. To migrate a chosen region sooner, run `docker compose exec sync-worker node --import tsx scripts/sync-osm-region.ts --region-id=<id> --pmtiles-only` with the actual numeric ID while the queue is idle. Check the engine in the build summary and a PMTiles byte-range response. Later updates can reuse or patch compatible archives.
4. Check the worker startup log for administrative regions. In `auto` mode, missing engine or schema metadata triggers a fresh build of the shared `data/cache/admin-regions.pmtiles`. Failed builds keep the previous archive. The bundled copy remains available as a fallback.

To roll back tile generation, wait for the queue to drain. Set `PMTILES_ENGINE=planetiler` and enable `COMPOSE_PROFILES=planetiler` in `.env`. Allow for the separate Java container and its memory ceiling. Start it with `docker compose --profile planetiler up -d planetiler`, then recreate the worker with `docker compose up -d --no-deps --force-recreate sync-worker`. Verify `docker compose exec planetiler java -version` and the next build summary. The profile starts the service and `PMTILES_ENGINE` selects it. Native deployments can use `PLANETILER_BIN` with the same engine setting. The next refresh of a Manby archive performs a full build. The exporter is configured separately via [`ARCHIMAP_GEO_BIN`](dev/env.md).

## Windows startup and recovery

The NODE-H1 deployment uses the `Archimap Startup and Recovery` scheduled task.
It runs as SYSTEM at Windows startup and every five minutes, with five one-minute
retries if Docker or the application is not ready. The task executes
`C:\ProgramData\Archimap\ensure-started.ps1` and records failures in `startup.log`
in the same directory. Docker itself must have its own boot startup configured.

The recovery script starts the existing Compose project without building or pulling
images and checks `/readyz`. All managed services use `restart: unless-stopped`.
For planned downtime, disable the scheduled task before stopping the stack, then
enable it again afterwards. Inspect `Get-ScheduledTaskInfo -TaskName 'Archimap Startup and Recovery'` and verify `LastTaskResult` is zero after a manual task run.

## Automated Docker releases

Pushing an `X.Y.Z` Git tag starts `.github/workflows/docker-release.yml`. Wait for it to
publish and verify `streletskiy/archimap:X.Y.Z` and `streletskiy/archimap:latest` for both
`linux/amd64` and `linux/arm64` before publishing the matching GitHub release.

## Upgrading to 0.11.0

This release changes PostgreSQL from 16 to 19, PostGIS from 3.4 to 3.7 and Redis from 7 to 8. Plan a maintenance window. Test the restore on separate volumes first. The standard application migration script only updates the Archimap schema.

1. Save the existing Compose file, environment, image digests and volume names. Take a physical PostgreSQL backup with `pg_basebackup` and check it with `pg_verifybackup`. Store a separate protected copy off the host. Check the installed extensions, roles, encoding and locale. The new image includes vector PostGIS, topology, fuzzy matching, Tiger Geocoder and pg_stat_statements. Installations with additional extensions such as PostGIS raster need an image that supports them before migrating.
2. Wait for region jobs to finish. Pause recovery and scheduled writers. Stop the web service and sync worker. Keep the old database running while taking a consistent logical dump. Use a protected directory and check each command's exit status. For the standard single application role, run the following in the old PostgreSQL container with a private backup volume mounted at `/backup`.

   ```sh
   pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /backup/archimap.dump
   pg_restore --list /backup/archimap.dump > /backup/contents.txt
   ```

3. Initialize an isolated instance of the new PostgreSQL image with the same database and role. Mount a **new** volume at `/var/lib/postgresql`. The data directory is now `19/docker` under that mount. Use the Compose ICU and UTF-8 initialization arguments. Restore with the new container's tools and the backup mounted read-only. For custom roles, restore their definitions and grants separately.

   ```sh
   pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error --no-owner /backup/archimap.dump
   vacuumdb -U "$POSTGRES_USER" -d "$POSTGRES_DB" --analyze-in-stages
   ```

4. Compare row counts, sequence values, extension versions and index validity. Check the collation version, spatial queries and text search. If preparing the new instance from an online snapshot, compare with a fresh dump after stopping writers and reconcile all differences before switching.
5. Check Redis persistence and wait for any AOF rewrite to finish. Stop Redis cleanly, copy the complete data directory including the AOF manifest to a separate volume, and test the new Redis image on the copy. Compare key counts allowing for expiring sessions. Verify `PING` and `INFO persistence`.
6. Set the top-level Compose volume names for `postgres-data` and `redis-data` to the verified new volumes using `external: true` and `name`. Remove obsolete image overrides or pin the new digests. Validate with `docker compose config --quiet`. Stop isolated test instances before starting Compose services on those volumes. Verify PostgreSQL health and Redis persistence before starting the worker and web service.
7. Verify readiness, the worker, map tiles, version and recovery task. Keep the old volumes intact. To roll back before accepting writes, stop the new services and restore the old configuration, images and volumes together. If writes have resumed, reconcile them before reverting. Never start an older server on the upgraded data directory.

## Publishing Compose dependency images

Push individual tags on the verified commit. Each tag builds the corresponding image for amd64 and arm64.

- `postgres-19.0-r1` for `POSTGRES_IMAGE`
- `redis-8.12.2-r1` for `REDIS_IMAGE`
- `osm2pgsql-2.3.1-r1` for `OSM2PGSQL_IMAGE`
- `planetiler-0.12.0-r1` for the optional `PLANETILER_IMAGE`

Pin the published digests. With an idle region queue, verify the osm2pgsql flex import and run `MANBY_BIN=/usr/local/bin/manby node --import tsx --test tests/integration/manby.integration.test.ts` in a Linux checkout with dependencies and Manby installed. Test the Planetiler integration separately when publishing that profile. Check worker health and PMTiles range responses after cutover.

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
- Verify the configured `osm2pgsql` service or native executable is available to the worker.
- For archive failures, verify `docker compose exec sync-worker manby --version`, scratch space and the worker memory ceiling. For a configured [Planetiler rollback](#switching-the-pmtiles-engine), check the sidecar or native `PLANETILER_BIN`.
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
