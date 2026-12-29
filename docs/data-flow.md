# Data Flow

Detailed managed OSM import reference: [OSM Import Pipeline](osm-import-pipeline.md)

## Configuration flow

1. Master admin manages OSM data regions in `Admin -> Data`.
2. Region configs are stored in DB tables for:
   - region settings/status
   - sync run history
   - feature-to-region membership
3. Standard region creation comes from the curated admin region catalog (`frontend/static/admin-regions.geojson` + `src/lib/server/data/region-catalog.json`).
4. Extract metadata source of truth is repository-local manifest data (`extractSource`, `extractId`, `downloadUrl`, optional `stateUrl`).

## Managed sync pipeline

1. Scheduler recalculates `nextSyncAt` per enabled region.
2. Each region can have its own schedule, but execution always goes through one in-process queue.
   - Queue requests are deduplicated per region (`queued`/`running`) to prevent duplicate run rows from concurrent startup/scheduler/manual triggers.
   - Schedule recomputation is coalesced and performed in the background so region save/sync requests do not wait for the full timer refresh.
3. Queue launches [`scripts/sync-osm-region.ts`](../scripts/sync-osm-region.ts) for a concrete `regionId`.
4. The sync script acts as an orchestrator and delegates the real stages to `scripts/region-sync/**`:
   - `extract-download.ts`: curated catalog lookup + aria2-backed upstream PBF download with stage progress
   - `osm2pgsql-import.ts`: `osm2pgsql` flex import into per-run PostgreSQL staging schema
   - `import-applier.ts`: transactional merge/apply from staging into canonical tables + protected PMTiles swap
   - `region-db.ts`: region config loading + current-members export, including direct GeoJSON feature streaming for `--pmtiles-only`
   - `pmtiles-builder.ts` builds MVT archives from regional NDJSON using Manby by default or Planetiler when explicitly selected
5. The region sync script runs the full OSM import pipeline described in [OSM Import Pipeline](osm-import-pipeline.md):
   - curated manifest validation and aria2-backed PBF download from the stored upstream URL
   - `osm2pgsql` flex import into PostgreSQL staging
   - transactional merge into `osm.building_contours` and `data_region_memberships`
   - region-specific PMTiles build and protected swap
6. The result is:
   - a refreshed union dataset in the runtime DB
   - a refreshed PMTiles archive for the target region
   - updated region sync metadata and bounds for runtime clients
7. For managed in-app syncs, the runtime runs post-sync maintenance through `ServerRuntime` boot modules:
   - `search-index.boot.js` rebuilds the search read-model (`building_search_source` in PostgreSQL, `building_search_source` + `building_search_fts` in SQLite) and dispatches incremental refreshes to `workers/refresh-search-index.worker.ts`
   - `design-ref-suggestions.boot.js` refreshes the distinct `design:ref` suggestion cache
   - `filter-tag-keys.boot.js` resets and schedules `filter_tag_keys_cache` refresh after the heavier read-model refreshes so the Postgres scans do not overlap

## Safety invariants

- No parallel sync jobs.
- No duplicate active runs per region: enqueue checks return the existing `queued`/`running` run instead of creating a new one.
- Neighboring or overlapping extract bounds are allowed; shared OSM objects stay safe because membership is tracked per region and cleanup deletes only true orphans.
- If a region import produces `0` features, the sync fails and the previous successful PMTiles file is kept.
- If PMTiles build/swap fails, the previous successful PMTiles file is restored and region data cleanup is not silently committed.
- Interrupted `queued/running` runs are recovered on restart as failed/abandoned and then automatically re-queued once during startup.
- Managed region sync is PostgreSQL-only; SQLite, QuackOSM, DuckDB, Python importer, `osmium`, and `tippecanoe` are not part of the managed runtime path anymore.

## Runtime request flow

1. UI requests `/app-config.js`.
2. Runtime config includes:
   - `buildingRegionsPmtiles[]` with `id`, `bounds`, `url`, `sourceLayer`, zoom range, and last successful sync timestamp
3. Main map activates only region PMTiles whose bounds intersect the current viewport.
4. Admin/account maps can bind to all available region PMTiles at once.
5. `/api/data/regions/:regionId/pmtiles` serves region PMTiles with HTTP Range support.

## Search/filter/building APIs

- Existing building/search/filter APIs continue to read the union dataset from `osm.building_contours`.
- Search source rows are normalized in Node.js from raw `tags_json` plus `local.architectural_info` via `src/lib/server/services/search-index-source.service.ts`, shared by incremental updates and full rebuild worker. The normalized search text now also includes `design:ref` / `design_ref`.
- This keeps `/api/building/*`, `/api/building-info/*`, `/api/search-buildings`, and filter endpoints aligned in single-region and multi-region setups.

## Operational notes

- Region PMTiles are named by region slug on disk; runtime/API addressing uses numeric `regionId`.
- `server.ts` is only a thin entrypoint; runtime orchestration is built by `ServerRuntime` and split across `src/lib/server/boot/server-runtime.boot.ts` plus `server-runtime.{config,middleware,routes}.ts`.
- Search index rebuild runs after successful syncs so search/filter APIs stay aligned with the union dataset. Incremental refreshes for accepted edits, deletions, and OSM cleanup are queued to a dedicated worker instead of running inline in the request handler.
- Bounds-driven PMTiles activation is rectangle-based, not polygon-precise by extract shape.
