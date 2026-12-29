# Environment

## Public vs private

- Public client config is delivered only through `/app-config.js`.
- Server secrets stay private in process env and server-only modules.
- Do not add secrets to frontend source or static assets.

## Core required variables (production)

- `SESSION_SECRET`
- `APP_BASE_URL`
- `DB_PROVIDER`
- `DATABASE_URL` or `POSTGRES_HOST`/`POSTGRES_PORT`/`POSTGRES_DB`/`POSTGRES_USER`/`POSTGRES_PASSWORD` when `DB_PROVIDER=postgres`
- `DATABASE_PATH` / `ARCHIMAP_DB_PATH` when `DB_PROVIDER=sqlite`
- `REDIS_URL` (recommended; or enable explicit memory fallback)

The exhaustive template with current defaults and comments is [`.env.example`](../../.env.example).

## Database provider toggle

- `DB_PROVIDER` - `sqlite` or `postgres`.
- Default if unset: `postgres` for non-development environments, `sqlite` for `NODE_ENV=development`.
- `DATABASE_URL` - required when `DB_PROVIDER=postgres`.
- `SQLITE_URL` - optional SQLite URL/path; existing `DATABASE_PATH`/`ARCHIMAP_DB_PATH` remain supported.

## Data/database paths

- `DATABASE_PATH` (alias)
- `ARCHIMAP_DB_PATH`
- `OSM_DB_PATH`
- `USER_AUTH_DB_PATH`
- `LOCAL_EDITS_DB_PATH`
- `USER_EDITS_DB_PATH`

## PostgreSQL/PostGIS settings

- `POSTGRES_HOST`
- `POSTGRES_PORT`
- `POSTGRES_DB`
- `POSTGRES_USER`
- `POSTGRES_PASSWORD`

## Security knobs

- `APP_BASE_URL`
- `TRUST_PROXY`
- `SESSION_COOKIE_SECURE`
- `SESSION_ALLOW_MEMORY_FALLBACK`
- `APP_SETTINGS_SECRET`
- `CSP_CONNECT_SRC_EXTRA` - defaults to CARTO tile hosts, `api.maptiler.com`, and the public Overpass origins used by the browser fallback

## Observability and app identity

- `LOG_LEVEL`
- `METRICS_ENABLED`
- `APP_DISPLAY_NAME`

## Docker image selection

- `ARCHIMAP_IMAGE` - optional compose image tag for the `archimap` service.
- Local source builds should usually leave it unset or point it to a local tag such as `archimap-local:dev`.
- Pull-based deploys should set it to a published registry tag such as `streletskiy/archimap:1.2.3`.

## DB-backed data settings

- Runtime OSM region settings live in `Admin -> Data`.
- Each enabled region stores its extract query, schedule, PMTiles zooms/layer, bounds, sync status, and run history in the application DB.
- The map runtime receives regional PMTiles metadata only through `/app-config.js`.

## DB-backed general settings

- `Admin -> Settings` stores runtime general settings in DB.
- Basemap selection (`carto|maptiler|custom`) and the public `MapTiler` browser key are delivered to clients only through `/app-config.js`.
- Custom basemap TileJSON URL and optional API key are also stored in DB settings, but the browser uses same-origin proxy routes for custom TileJSON and tiles, while glyphs and sprites are served from local static assets, so no custom basemap host needs to be added to CSP.

## Region defaults

- `AUTO_SYNC_ENABLED`
- `AUTO_SYNC_ON_START`
- `AUTO_SYNC_INTERVAL_HOURS`
- `BUILDINGS_PMTILES_SOURCE_LAYER`
- `BUILDINGS_PMTILES_MIN_ZOOM`
- `BUILDINGS_PMTILES_MAX_ZOOM`

There is no env-based region selector anymore. Extract queries are configured only in `Admin -> Data`.

These values are not the runtime source of truth. They are used only as server-side defaults when DB-backed region fields are missing.

On first startup with an empty data-settings DB, bootstrap only records that DB-backed settings are active; it does not import regions from env anymore.

## System envs that stay outside admin UI

- `DATABASE_URL`, `DATABASE_PATH`, `ARCHIMAP_DB_PATH`, `OSM_DB_PATH`
- `LOCAL_EDITS_DB_PATH`, `USER_EDITS_DB_PATH`, `USER_AUTH_DB_PATH`
- `ARIA2_BIN` - optional absolute path to `aria2c`. The Docker runtime image ships `aria2c` out of the box.
- `REGION_SYNC_ALLOW_FETCH_FALLBACK` - fallback policy for direct use of the download helper. Managed source preparation also supports streamed fetch when `aria2c` is unavailable.
- `OSMIUM_BIN` - native Osmium executable; default `osmium`. The Docker application image includes it.
- `OSMIUM_CONTAINER` - optional existing container for Osmium execution instead of the native executable.
- `OSMIUM_HOST_DATA_ROOT` / `OSMIUM_CONTAINER_DATA_ROOT` - shared data-volume path mapping for container execution; defaults are `ARCHIMAP_DATA_DIR` or `/app/data` on the host side and `/app/data` inside the container. Tool input/output paths must stay inside this root.
- `REGION_SYNC_MAX_DIFFS` - maximum contiguous replication files per update; default `11000`, capped at `20000`. The default covers a normal weekly (`168` hour) minute-feed gap; larger gaps or byte-limit violations trigger a full-source refresh.
- `REGION_SYNC_MAX_DIFF_BYTES` - maximum compressed bytes per replication diff; default `8388608` (8 MiB).
- `REGION_SYNC_MAX_DIFF_TOTAL_BYTES` - maximum compressed diff bytes per catch-up batch; default `134217728` (128 MiB).
- `REGION_SYNC_DIFF_CONCURRENCY` - concurrent regional diff downloads; default and maximum `8`. A catch-up batch requests the latest state, the target state and `N` diff files (`N + 2` requests); an unchanged cursor needs only the latest-state request.
- `REGION_SYNC_DIFF_TIMEOUT_MS` - timeout per replication HTTP request; default `30000`, capped at `120000`.
- `REGION_SYNC_SOURCE_REBASE_DAYS` - refresh the complete regional source after this age even if replication is available; default `30`, capped at `365`. This also bounds accumulation of objects that leave a provider extract.
- `PMTILES_ENGINE` selects `manby` (default) or `planetiler` for both regional and administrative PMTiles. Invalid values fail the build. An engine change prevents reuse and patching until [the next full build](../runbook.md#switching-the-pmtiles-engine).
- `MANBY_BIN` points to the executable. The app image sets `/usr/local/bin/manby`. For local use the default is `manby` on `PATH`.
- `MANBY_THREADS` sets the positive integer thread count, default `1`.
- `MANBY_MEMORY_BUDGET` sets the Manby CLI memory budget, default `192M`. Allow extra memory for the worker, file cache and other allocations. See [the small VPS configuration](../performance/low-memory.md).
- `ARCHIMAP_GEO_BIN` is the absolute path to the native PostgreSQL exporter and large replication file validator. The app image sets `/usr/local/bin/archimap-geo`. An empty value selects the Node exporter and streaming gzip checks independently of the tile engine. Switching exporters invalidates the region archive signature.
- `PMTILES_NGINX` is set to `true` for the web service by [the nginx override](../../docker-compose.nginx.yml). Only enable it behind the supplied proxy, which replaces the internal request header and keeps the app port private. The override binds to `127.0.0.1` on `PORT` regardless of `ARCHIMAP_BIND_ADDRESS`. `PMTILES_NGINX_IMAGE` can override the pinned Alpine image. See [setup and rollback](../performance/low-memory.md#local-nginx-for-pmtiles).
- `PLANETILER_BIN` selects a native Planetiler command for the optional `planetiler` engine. Compose can instead use the sidecar with `COMPOSE_PROFILES=planetiler`.
- `PLANETILER_CONTAINER` - existing Planetiler container used when native execution is unavailable; default `archimap-planetiler`.
- `PLANETILER_HOST_DATA_ROOT` / `PLANETILER_CONTAINER_DATA_ROOT` - shared path mapping for Planetiler inputs, schemas and completed outputs; defaults `/app/data` in the caller and `/data` in the engine container. Override these for host-side development with a different shared-volume path.
- `REGION_SYNC_PLANETILER_LOCAL_IO` - default `true`: container execution stages input, feature sorting and output in a unique container-local `/tmp` directory, then copies the completed archive back once. `false` (also `0` or `off`) uses a unique shared workspace instead. Native execution uses the system temporary directory by default without copying its input. This changes disk placement only; rendering settings remain unchanged.
- `REGION_SYNC_TILE_INPUT_DIR` sets an absolute scratch directory. Compose mounts the worker’s `tile-inputs` volume at `/app/data/tile-inputs` for the NDJSON export and Manby scratch files. Without this setting, the region workspace holds the export and Manby uses the system temporary directory. The optional Planetiler sidecar mounts the volume read-only at `/data/tile-inputs`.
- `REGION_SYNC_EMIT_STAGE_JSON` - emits structured stage/progress events from the managed sync CLI. The legacy `PMTILES_PROGRESS_JSON` / `PMTILES_PROGRESS_INTERVAL_SEC` variables do not control the current builder.
- `REGION_SYNC_WORKSPACE_STALE_HOURS` - stale-cleanup threshold for leftover `data/workspaces/archimap-region-*` per-run workspaces; default `24`.
- `REGION_SYNC_IMPORT_APPLY_BATCH_SIZE` - apply-stage batching knob for the PostgreSQL merge/apply path.
- `REGION_SYNC_RENDER_CACHE_REFRESH` - legacy opt-in maintenance of `osm.region_render_features`; default `false`. Managed sync and `--pmtiles-only` export directly from canonical rows and do not depend on that cache.
- `ADMIN_REGIONS_PMTILES_ON_START` controls startup publication to `data/cache/admin-regions.pmtiles`. The default `auto` checks the archive, input hash, engine, schema revision, layer and zoom range. `always` rebuilds on every start. `never` skips the check and build.
- `SESSION_SECRET`, `APP_SETTINGS_SECRET`, SMTP credentials, Redis/session settings

## Map defaults

- `MAP_DEFAULT_LON`
- `MAP_DEFAULT_LAT`
- `MAP_DEFAULT_ZOOM`

These values are used as fallback camera only when neither URL nor the saved client-side camera provide a valid position.

## Troubleshooting

- `DB_PROVIDER=postgres` and login looks stateless in local HTTP:
  set `SESSION_COOKIE_SECURE=false` for non-HTTPS local runs.
- `DB_PROVIDER=postgres` but startup fails:
  verify `DATABASE_URL` (or full `POSTGRES_*`) and run `npm run db:pg:migrate`.
- `node --import tsx scripts/sync-osm-region.ts --region-id=<id>` fails before extract starts:
  verify `DB_PROVIDER=postgres`, `DATABASE_URL`, and that `osmium` and `osm2pgsql` are available in the runtime.
- Source cache is missing or damaged:
  the next sync validates SHA-256 and downloads a fresh source; keep `data/source-cache/` on the persistent data volume to avoid repeated full downloads.
- Canonical building data needs a forced re-import:
  use `--force-import`; this bypasses the unchanged-source import shortcut while preserving normal source validation and replication.
- `node --import tsx scripts/sync-osm-region.ts --region-id=<id>` fails during PMTiles build:
  check the selected engine, `MANBY_BIN` and scratch disk space. For Planetiler, verify `PLANETILER_BIN` or the running `PLANETILER_CONTAINER` and shared path mapping. `REGION_SYNC_PLANETILER_LOCAL_IO=false` moves Planetiler scratch work onto the shared output filesystem.
- Newly created regions do not appear on the map:
  verify the region has a successful sync, non-empty bounds, and a PMTiles file under `data/regions/`.

Reference template: [`.env.example`](../../.env.example).
