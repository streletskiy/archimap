# Docker Build and Release

## Goals

- Reuse cached layers when only source files change.
- Keep runtime image minimal and predictable.
- Deliver updates via registry layers (`push/pull`), not tar archives.

## Dockerfile Stages

Reference: [`Dockerfile`](../../Dockerfile)

1. `deps`

- Installs backend production dependencies from `package-lock.json`.
- Includes a build-only native toolchain so SQLite can be built for musl when no prebuilt binary is available.

2. `frontend-deps`

- Installs frontend dependencies from `frontend/package-lock.json`.
- Isolated from backend source changes.

3. `frontend-runtime-deps`

- Starts from `frontend-deps` and prunes dev dependencies with `npm prune --omit=dev`.
- Keeps the runtime image free of frontend dev dependencies.

4. `frontend-build`

- Generates version metadata and builds frontend bundle from committed frontend assets.
- Installs the backend production dependency tree in the build-platform stage so `scripts/generate-version.ts` uses a matching native `esbuild` binary.
- Does not reuse the runtime `deps` layer.

5. `runtime-base`

- Installs aria2, Docker CLI, certificates, and SQLite/zlib runtime libraries from Alpine.
- Applies available Alpine package updates and removes npm and npx from the runtime filesystem.

6. `runtime`

- Uses digest-pinned `node:26.15.1-alpine3.25`.
- Contains only runtime assets:
  - backend runtime code (`server.sveltekit.ts`, `server.ts`, `src/`, `scripts/`, `workers/`)
  - `frontend/build`
  - `frontend/static`
  - production `node_modules`
  - `aria2`, `osmium`, `archimap-geo`, Manby and Docker CLI. Compose runs `osm2pgsql` separately. The [Planetiler profile](../runbook.md#switching-the-pmtiles-engine) adds an optional Java container.
  - no QuackOSM / DuckDB / Python importer / `tippecanoe` runtime dependency for managed region sync

## Cache Stability Rules

- Dependency install is isolated before source code copy.
- Frontend dependency install is isolated from frontend sources.
- BuildKit cache mounts reuse npm downloads (`/root/.npm`). Alpine runtime packages are installed without a retained package cache.

## Build Context

`.dockerignore` excludes heavy and volatile paths:

- `.git`, `node_modules`, `frontend/node_modules`
- frontend local artifacts (`frontend/.svelte-kit`, `frontend/build`)
- local data and temporary files (`data`, `tmp`, `cache`, logs)
- test artifacts (`playwright-report`, `test-results`, `coverage`)
- local env files (`.env`, `.env.*`, except examples)

## Release Pipeline

Every push to `dev` runs [`.github/workflows/docker-dev.yml`](../../.github/workflows/docker-dev.yml). The workflow:

- builds only `linux/amd64` and publishes `streletskiy/archimap:dev`
- uses the same build metadata and hashed `runtime-base` tag as the release scripts
- builds `runtime-base` only when its derived tag is missing from Docker Hub
- reuses GitHub Actions caches and cancels superseded builds so an older commit cannot overwrite a newer `dev` image

Every pushed `X.Y.Z` tag runs
[`.github/workflows/docker-release.yml`](../../.github/workflows/docker-release.yml). The workflow:

- builds and publishes `linux/amd64` and `linux/arm64`
- publishes both `streletskiy/archimap:X.Y.Z` and `streletskiy/archimap:latest`
- checks that the shared `runtime-base` supports both release platforms before reusing it
- verifies both published tags and platforms before completing

The repository must have these GitHub Actions secrets:

- `DOCKERHUB_USERNAME` — Docker Hub account name
- `DOCKERHUB_TOKEN` — Docker Hub personal access token with read/write permission

Deploy the current development image:

```bash
export ARCHIMAP_IMAGE=streletskiy/archimap:dev
docker pull streletskiy/archimap:dev
docker compose up -d
```

The release scripts below remain available as a manual fallback and for custom registries.

Use release scripts:

- [`scripts/release-docker.ps1`](../../scripts/release-docker.ps1)
- [`scripts/release-docker.sh`](../../scripts/release-docker.sh)

```powershell
./scripts/release-docker.ps1 -Version 1.2.3 -Latest
```

```bash
chmod +x ./scripts/release-docker.sh
./scripts/release-docker.sh --version 1.2.3 --latest
```

What it does:

- Enables BuildKit (`DOCKER_BUILDKIT=1`)
- Builds multi-arch image with `docker buildx`
- Pushes image tags to registry
- Publishes build cache (`type=registry`)

Push to another Docker account/repository:

```powershell
./scripts/release-docker.ps1 -Version 1.2.3 -Image yourname/archimap
```

```bash
./scripts/release-docker.sh --version 1.2.3 --image yourname/archimap
```

Before push, authenticate:

```bash
docker login
```

Server deploy (layer-based):

```bash
export ARCHIMAP_IMAGE=streletskiy/archimap:1.2.3
docker pull streletskiy/archimap:1.2.3
docker compose up -d
```

Docker downloads only changed layers during pull.

`docker-compose.yml` reads `ARCHIMAP_IMAGE`, so the same compose file can be used for:

- local source builds (`docker compose up --build`, default image tag `archimap-local:dev`)
- registry deploys (`ARCHIMAP_IMAGE=streletskiy/archimap:<version> docker compose up -d`)

The `archimap` service also sets `pull_policy: never`. Compose therefore does not silently pull a registry image for the app service when the local Docker image cache was wiped or Docker was reinstalled. This avoids accidentally booting an older published tag while iterating on the local working tree:

- for local source changes, rebuild explicitly with `docker compose up -d --build archimap`
- for published releases, pull the image first (`docker pull streletskiy/archimap:<version>`) and then run `docker compose up -d`

The application image includes Manby and the native PostgreSQL exporter. The worker runs these binaries directly. The default stack contains `archimap`, `sync-worker`, `osm2pgsql`, `db-postgres` and `redis`. The [low-memory configuration](../performance/low-memory.md) adjusts limits for a small VPS.

The committed `admin-regions.pmtiles` seeds the shared cache. On startup the worker compares the archive metadata with the served GeoJSON, selected engine and expected layer contract. It publishes the replacement to `data/cache/admin-regions.pmtiles` after a successful build. With `ADMIN_REGIONS_PMTILES_ON_START=auto`, a legacy metadata file triggers one refresh even if the input hash matches.

## PostgreSQL + PostGIS (default in Compose)

`docker-compose.yml` starts PostgreSQL 19 with PostGIS 3.7 by default. Existing installations must [migrate the database and Redis volumes](../runbook.md#upgrading-to-0110) before starting this stack.

```bash
docker compose up -d
```

The Compose service sets `shm_size: 512m` for `db-postgres` because Docker's default 64MB `/dev/shm` is often too small for PostGIS parallel workers and bbox filter queries.
It logs autovacuum runs lasting at least five seconds. New databases use ICU collation with the en-US locale.

Pending PostgreSQL migrations are applied automatically on app startup. Manual migrations/smoke remain available in the compose network for recovery or verification:

```bash
docker compose exec archimap node --import tsx scripts/postgres-migrate.ts
docker compose exec archimap node --import tsx scripts/postgres-smoke.ts
```

When an updated image contains storage-compaction PostgreSQL migrations, the first container start applies them automatically to the existing database. Expect a longer first boot and keep extra free disk space available temporarily while large tables are rebuilt.

Avoid bind-mounting local `./db` into `/app/db` on deployment hosts. The runtime image already contains `db/postgres/migrations`, and masking that path can make the app start against an empty schema.

If PostgreSQL logs `could not resize shared memory segment` or `could not attach to dynamic shared area` during `POST /api/buildings/filter-matches`, raise the `shm_size` value further or reduce parallelism for the affected query.

## Validate Layer Sizes

```bash
docker history streletskiy/archimap:1.2.3
```

Check that:

- dependency layer is separate and stable
- frontend build layer is separate
- runtime layers are small except unavoidable tool binaries
