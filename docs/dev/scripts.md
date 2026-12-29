# Scripts

## Core

- `npm run dev`: build frontend then run server.
- `npm run frontend:dev`: run the frontend Vite dev server only. It first regenerates `frontend/static/theme-init.js` from `frontend/src/theme-init.ts`, then synchronizes SvelteKit types using `frontend/vite.config.ts`.
- `npm run build`: production frontend build.
- `npm run frontend:build`: production frontend build only. It first regenerates `frontend/static/theme-init.js` from `frontend/src/theme-init.ts`, then synchronizes SvelteKit types using `frontend/vite.config.ts`.
- `npm run start`: run server.
- `npm run lint` checks TypeScript with Oxlint and JavaScript and Svelte components with ESLint.
- `npm run frontend:lint` runs the frontend portion of those checks.
- `npm run frontend:check` synchronizes SvelteKit configuration and runs Svelte diagnostics with TypeScript 7 and the Svelte content mapper. Warnings fail the check.
- `npm run frontend:preview`: preview the built frontend locally. It first regenerates `frontend/static/theme-init.js` from `frontend/src/theme-init.ts`, then synchronizes SvelteKit types using `frontend/vite.config.ts`.
- `npm run test`: CI-like non-E2E local gate (`frontend:build` + unit + integration + syntax + security + smoke).
- [`node --import tsx scripts/generate-version.ts`](../../scripts/generate-version.ts): generate backend/frontend build version files.
- `npm run version:print`: print generated version payload.
- `npm run format:check`: Prettier check for repo docs/config formats.

## Testing

- `npm run test:unit`
- `npm run test:integration`
- `npm run test:integration:postgres`
- `npm run test:security`
- `npm run test:smoke`
- `npm run test:e2e`
- `npm run db:pg:smoke`

## Performance / analysis

- `npm run perf:smoke`: local latency + bundle snapshot report.
- `npm run analyze`: build with bundle visualizer (`frontend/build/bundle-analysis.html`).

## Data operations

- `npm run migrate`: DB migrations.
- `npm run db:seed`: seed demo admin user into auth DB.
- `npm run admin:create-master -- --email=<email> --password=<password>`: create or promote master admin.
- `npm run tiles:build -- --region-id=<id>`: build/sync one managed region through the region pipeline.
- `python scripts/build-admin-regions-geojson.py`: rebuild the admin region coverage GeoJSON in `frontend/static/admin-regions.geojson`. Country coverage primarily follows Geofabrik extracts with Natural Earth display contours, combined extracts such as Senegal and Gambia and Israel and Palestine can use Natural Earth unions, Somalia is expanded with the Natural Earth Somaliland polygon, `guernsey-jersey` is restored through a Natural Earth Jersey + Guernsey union, Cyprus uses a Natural Earth full-island union, Kosovo uses a Natural Earth `XK` override, curated `osmfr` country coverage fills gaps such as Kuwait, Qatar, and Aland Islands, Falkland Islands are added through an explicit Geofabrik extract alias with a Natural Earth contour, US states reuse Natural Earth Admin 1 boundaries for admin-map display, Russia regions reuse Natural Earth Admin 1 boundaries while keeping `osmfr` extract ids except for Crimea where the Crimea Republic and Sevastopol Natural Earth polygons are merged into one `geofabrik` `russia/crimean-fed-district` contour, curated `osmfr` overlays add missing regions such as Lesser Antilles and Reunion, and Kazakhstan has its Baikonur gap filled for admin selection.
- `npm run admin:regions:pmtiles` rebuilds `frontend/static/admin-regions.pmtiles` from the checked-in GeoJSON and writes the input hash, engine, schema revision, layer and zoom range to the companion `.meta.json`. Use `MANBY_BIN` or put `manby` on `PATH`. The [Planetiler fallback](../runbook.md#switching-the-pmtiles-engine) is explicit. Runtime refreshes publish a separate copy under `data/cache`.
- `node --import tsx scripts/ensure-admin-regions-pmtiles.ts`: verify the served admin coverage archive under `frontend/build/client/` and rebuild it only if the committed metadata/hash says the archive is stale or missing.
- `node --import tsx scripts/sync-osm-region.ts --region-id=<id>`: direct managed region sync orchestrator.
- `node --import tsx scripts/sync-osm-region.ts --region-id=<id> --pmtiles-only`: rebuild PMTiles from already imported DB rows.
- `node --import tsx scripts/benchmark-region-sync.ts --region-id=<id>`: run the live region sync pipeline against a real managed region, capture stage timings/peak RSS/PMTiles build metadata, and write a JSON report under `.benchmarks/`. It auto-seeds the region catalog row from `frontend/static/admin-regions.geojson` when needed, and supports `--passes`, `--pmtiles-only`, `--output`, and `--sample-interval-ms`.

Notes:

- `scripts/sync-osm-region.ts` is intentionally thin; implementation stages live in `scripts/region-sync/extract-download.ts`, `osm2pgsql-import.ts`, `region-db.ts`, `import-applier.ts`, and `pmtiles-builder.ts`.
- Managed region sync uses PostgreSQL. Regional replication applies diffs with `osmium`.
- `pmtiles-builder.ts` runs Manby by default for both full and partial builds. The [environment settings](env.md) cover engine selection and scratch space.
- Managed imports use `osm2pgsql` flex into a per-run PostgreSQL staging schema and then merge into canonical tables; `REGION_SYNC_IMPORT_APPLY_BATCH_SIZE` still controls apply batching details where relevant.
- `frontend/vite.config.ts` is the source of truth for SvelteKit 3 configuration, adapter settings, and shared aliases.
- `frontend/src/theme-init.ts` is the source of truth for the initial theme bootstrap. The generated `frontend/static/theme-init.js` is produced by frontend `generate:bootstrap`; do not edit the generated file directly.
- Docker containers start through `scripts/runtime-start.ts`, which runs `scripts/ensure-admin-regions-pmtiles.ts` before booting `server.sveltekit.ts`.
- `npm test` does not run Playwright; use `npm run test:e2e` separately when finalizing UI-impacting changes.
- For shared UI work, `npm run frontend:check`, `npm run frontend:build`, and `npm run test:e2e` are the minimum practical frontend contour.
