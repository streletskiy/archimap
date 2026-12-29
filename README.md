# Archimap

Archimap is a self-hosted platform for architectural mapping and building analysis. It is built for architects, urban planners, GIS teams, and other specialists who need to inspect OpenStreetMap building data, enrich it with local project context, and keep it synchronized with a shared map workflow.

## Features

- Sync OpenStreetMap building data into a local, project-owned database and tile set.
- Explore buildings visually by floors, style, materials, function, density, surrounding context, and a switchable 3D building mode that automatically uses `building:part` volumes when they are available, including the uncovered remainder of the parent footprint when parts do not cover the whole building, for both regional PMTiles and Overpass fallback data; in 3D mode hover, selection, filter highlighting, and click hit-testing move to the extruded volumes themselves while flat footprint overlays stay hidden.
- When a viewport falls outside processed regions, load nearby buildings from a curated set of public Overpass endpoints directly in the browser via explicit controls, cache them locally, and let users create edits for them; on first save the app stores the source geometry/tags snapshot server-side so the same OSM id can be reopened later without relying on the browser cache.
- Configure visual filters to expose missing architectural tags, compare building attributes, and focus on gaps in the map data.
- Edit architectural tags and building metadata directly on the map with a review-and-moderation workflow.
- Bulk edit multiple selected buildings on the map with Shift+Click and apply the same non-address changes to all of them.
- Merge approved local changes and publish them back to OpenStreetMap when needed.
- Work in a multilingual UI with runtime language switching.
- Deploy privately with full control over data, tiles, and sessions.

## Stack

- Frontend and public runtime: SvelteKit
- Map rendering: MapLibre + PMTiles
- Managed region sync + runtime data path: PostgreSQL + PostGIS
- PMTiles generation with Manby in the sync worker
- Sessions: Redis optional
- UI layer: Tailwind CSS v4 + shadcn-svelte + Bits UI

## Quick Start

### Local development

Use Node.js 26 LTS, version 26.15.1 or newer.

```bash
npm ci
npm --prefix frontend ci
cp .env.example .env
npm run dev
```

Create a master admin user to access the dashboard:

```bash
npm run admin:create-master -- --email=admin@example.com --password=securepassword
```

Optional production-like run:

```bash
npm run build
npm run start
```

### Docker

**Upgrading an existing installation to 0.11.0?** [Migrate PostgreSQL and Redis on separate volumes](docs/runbook.md#upgrading-to-0110) before starting the updated Compose stack. Keep the original volumes for rollback.

```bash
docker compose up --build
```

`docker-compose.yml` defaults to PostgreSQL + PostGIS and is the supported setup for managed region syncs.

Managed region sync architecture in this repository is:

- PostgreSQL-only for managed imports and runtime building data.
- Curated extract catalog from repository-managed manifest/admin map data.
- Aria2-backed PBF download from known upstream URLs, with live progress in the sync console and admin status card.
- `osm2pgsql` flex import into PostgreSQL staging, then controlled merge into canonical tables.
- The worker streams regional features to NDJSON and runs the bundled Manby binary. The same engine builds administrative boundaries. Planetiler remains available through the [rollback procedure](docs/runbook.md#switching-the-pmtiles-engine).

For a single small VPS see [the low-memory Compose configuration and measurements](docs/performance/low-memory.md) and [the optional local nginx service for PMTiles ranges](docs/performance/low-memory.md#local-nginx-for-pmtiles).

### Basemap provider

Open `Admin -> Settings` and choose `CARTO`, `MapTiler`, or `Custom`.

- `Custom` accepts any TileJSON URL, for example `http://localhost:8080/current.json` during local PMTiles testing.
- An optional API key can be stored alongside the URL when the upstream basemap service expects `?key=...`.
- If ArchiMap runs in Docker and the basemap service runs on the host machine, use a host-reachable address such as `http://host.docker.internal:8080/current.json` instead of raw `localhost`.
- Custom basemap TileJSON and tile requests are proxied through same-origin routes, while sprite and glyph assets are served from local static files, so the browser does not need direct access to the upstream host or `protomaps.github.io`.
- The custom Protomaps style uses a monochrome, high-contrast palette inspired by Protomaps `white`/`black` themes while still using the local PMTiles schema.

## Docs

- Changelog -> [CHANGELOG.md](CHANGELOG.md)
- Full index -> [docs/README.md](docs/README.md)
- Architecture -> [docs/architecture.md](docs/architecture.md)
- UI architecture -> [docs/ui-architecture.md](docs/ui-architecture.md)
- Setup -> [docs/dev/setup.md](docs/dev/setup.md)
- Environment -> [docs/dev/env.md](docs/dev/env.md)
- Docker -> [docs/dev/docker.md](docs/dev/docker.md)
- Release process -> [docs/dev/release.md](docs/dev/release.md)
- OpenAPI contract -> [docs/openapi.yaml](docs/openapi.yaml)
- API guide -> [docs/api.md](docs/api.md)
- OSM import pipeline -> [docs/osm-import-pipeline.md](docs/osm-import-pipeline.md)
- Edits workflow -> [docs/edits-workflow.md](docs/edits-workflow.md)
- Runbook -> [docs/runbook.md](docs/runbook.md)
- Security -> [docs/security.md](docs/security.md)

## License

Apache-2.0. See [LICENSE](LICENSE).
