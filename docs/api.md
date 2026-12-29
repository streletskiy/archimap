# API

This page is a human-readable companion to [OpenAPI](openapi.yaml). `docs/openapi.yaml` is the canonical contract for request and response shapes; keep this summary aligned with it.

## Runtime routing

- Public HTTP runtime is `server.sveltekit.ts`.
- API/system endpoints are dispatched to the internal app runtime created by `src/lib/server/boot/server-runtime.boot.ts` and exported through thin `server.ts` entrypoint for:
  - `/api/**`
  - `/healthz`, `/readyz`, `/metrics`
  - `/app-config.js`, `/admin-regions.pmtiles`, `/favicon.ico`, `/.well-known/appspecific/com.chrome.devtools.json`, `/ui/**`

System notes:

- `GET /healthz` returns `200` when the process is alive.
- `GET /readyz` returns `200` when live PostgreSQL and session-store probes pass and `503` otherwise. Probes are coalesced and cached for one second, with a two-second deadline.
- `GET /metrics` returns Prometheus-style text payload when `METRICS_ENABLED=true` and an HTTP `Authorization: Bearer <token>` header is provided. The token can be supplied through `METRICS_TOKEN` (preferred for operators) or generated in the Admin Settings UI.
- `GET /metrics` returns `404` when metrics are disabled, and `401` if an invalid token is provided.

## Core endpoints

- `GET /admin-regions.pmtiles`
  - Streams the admin coverage archive with byte ranges and current file size/ETag, including after a startup rebuild.
- `GET /api/version`
  - Returns build/runtime version payload.
  - Cache: `Cache-Control: no-store`.
- `GET /api/search-buildings?q=...&limit=...&cursor=...&lon=...&lat=...&west=...&south=...&east=...&north=...`
  - Returns paginated building search results. Optional `styleKeys` is a URL-encoded JSON array of up to 128 exact canonical style keys (each at most 120 characters); it replaces text matching and makes `q` optional. All selected styles share one query, count and pagination.
  - Text search indexes OSM building tag keys and values as well as the named fields. Public local architectural values override their corresponding source values in the search document; names, addresses, styles, architects, and project references receive higher relevance weight than other tags.
  - Search uses the public indexed state. Pending/rejected personal edits affect authenticated building details and filters, but are not published into this shared search index. Dedicated `building:part` objects retain their existing exclusion from building search.
  - `q` is tokenized free text, not a structured `key=value` expression. Use filter rules for exact tag equality, literal substring/prefix matching, existence, or numeric comparisons; PostgreSQL full-text search does not imply arbitrary substring matching.
  - Result items include `name`, `address`, `style`, `architect`, and optional `designRef` when present.
  - Cache: `Cache-Control: public, max-age=15`, `ETag`.
- `GET /api/search-buildings-map?q=...&west=...&south=...&east=...&north=...&limit=...&lon=...&lat=...`
  - Map-oriented search variant that requires a bbox. Uses the same public all-tag text index, local override rules, and `styleKeys` contract as list search.
  - Returns `items[]`, `total`, and `truncated`.
  - Cache: `Cache-Control: public, max-age=15`, `ETag`.
- `GET /api/filter-tag-keys`
  - Returns cached list of allowlisted OSM tag keys that are currently present in `osm.building_contours`.
  - PostgreSQL maintains tag-key occurrence counts transactionally as contours change, including removal of the final occurrence of a key. The allowlist controls suggestions; structured match rules can address other valid tag keys.
  - The runtime reuses the persisted `filter_tag_keys_cache` after restarts and only cold-starts a rebuild when the cache is empty.
  - `warmingUp` stays true while a background rebuild is running, and turns false once the cache has been successfully rebuilt even if the resulting key list is empty.
  - Cache: `Cache-Control: public, max-age=300`, `ETag`.
- `GET /api/filter-presets`
  - Returns runtime map filter presets from DB-backed admin settings storage.
  - Each item contains `id`, stable `key`, `name`, `nameI18n`, optional `description`, and runtime-compatible `layers[]`.
  - `layers[]` is fully compatible with `normalizeFilterLayers(...)` and map filter pipeline execution.
  - Cache: `Cache-Control: public, max-age=60`, `ETag`.
- `POST /api/buildings/filter-data`
  - Body: `{ keys: ["way/123", "relation/456", ...] }`.
  - Returns merged filter payload for explicit building keys.
  - Each item includes `centerLon` and `centerLat` when the backend can derive a centroid from bbox metadata; the client uses those coordinates for low-zoom marker fallback.
- `GET /api/buildings/filter-data-bbox?minLon=&minLat=&maxLon=&maxLat=&limit=`
  - Returns tag/info set for current bbox.
  - Each item may include `centerLon` and `centerLat`; the client uses those coordinates when `filter-matches` is not available for low-zoom marker fallback.
  - Cache: `Cache-Control: private, no-cache`, `ETag` (may contain personal edits).
- `POST /api/buildings/filter-matches`
  - Body: `{ bbox: { west, south, east, north }, zoom|zoomBucket, renderMode?, includeLocations?, rules[], rulesHash?, maxResults? }`.
  - `rules[]` remains a flat per-request contract. Layer modes, priorities, presets, and color resolution are handled client-side by issuing one or more requests against this endpoint.
  - Supported operators: `contains`, `equals`, `not_equals`, `starts_with`, `exists`, `not_exists`, `greater_than`, `greater_or_equals`, `less_than`, `less_or_equals`.
  - Numeric operators expect a numeric `value`; `exists` / `not_exists` ignore `value`.
  - String operators are case-insensitive. `starts_with` treats `%`, `_`, and backslash literally. Existence requires a non-whitespace value; a missing/null value differs from an empty string for equality. Numeric comparisons accept a decimal point or comma and require the complete trimmed value to be numeric.
  - PostgreSQL evaluates the complete predicates against public architectural overrides and the caller's latest pending/rejected personal edits before applying the result limit. Personal edits can both add and remove matches; there is no preliminary 50,000-building candidate cutoff on this path.
  - Returns `{ matchedKeys[], matchedFeatureIds[], matchedLocations[], matchedCount?, meta: { rulesHash, bboxHash, truncated, elapsedMs, cacheHit } }`.
  - `matchedLocations[]` carries `{ id, lon, lat, count?, osmKey? }` points for low-zoom marker fallback; below `z<5` the backend can aggregate marker-mode matches into viewport-relative cells so the client does not need the full building list, while `z5-12` keeps stable point-level locations.
  - In PostgreSQL marker aggregation below zoom `5`, cell counts and `matchedCount` are calculated from all matches in the bbox before bounding the cell response. In contour/individual-marker mode, `maxResults` bounds returned buildings and `meta.truncated` indicates additional matches; `matchedCount` then describes the returned subset.
  - `includeLocations` defaults to `true`; `false` returns an empty `matchedLocations` array in contour mode. Marker mode always includes locations.
  - Responses support Brotli/gzip with `Cache-Control: private, no-store`. The short-lived server cache keys validated rules, actor, bbox, zoom, render mode, result limit and location option; client hashes are only echoed metadata.
- `POST /api/buildings/filter-matches-batch`
  - Body: `{ bbox: { west, south, east, north }, zoom|zoomBucket, renderMode?, includeLocations?, requests[] }`.
  - Each batch item uses the same flat `rules[]` contract as `POST /api/buildings/filter-matches`, with its own optional `id`, `rulesHash?`, and `maxResults?`.
  - PostgreSQL shares the spatial/effective-value projection across the batch and applies each item's predicates before that item's result limit. Personal override and complete low-zoom aggregation semantics are identical to the single endpoint.
  - Returns `items[]`, each item containing `matchedKeys`, `matchedFeatureIds`, `matchedLocations`, `matchedCount?`, and per-item `meta`.
  - `matchedLocations[]` follows the same low-zoom marker fallback contract as the single request endpoint, including optional `count` on aggregated points.
  - Batch meta includes overall `elapsedMs` and `cacheHit`. Compression and `includeLocations` follow the single-request contract. Identical ordered rule sets reuse cached results across client IDs; response IDs and hashes always belong to the current request.
- `GET /api/building/:osmType/:osmId`
  - Returns GeoJSON feature.
  - Cache: `Cache-Control: public, max-age=30`, `ETag`.
- `GET /api/building-info/:osmType/:osmId`
  - Returns merged info + moderation state.
  - With `?includeSource=true`, also returns `source_feature`, a GeoJSON feature with the source geometry and OSM tags or `null` if no contour or edit snapshot exists.
  - Editable merged fields include `name`, `style`, `design`, `design_ref`, `design_year`, `material`, `roof_shape`, `colour`, `levels`, `year_built`, `architect`, `address`, `archimap_description`.
  - Response also includes `design_ref_suggestions[]`, backed by a startup-warmed in-memory cache of known project numbers.
  - `material` can represent the concrete subtypes `concrete_panels`, `concrete_blocks`, and `concrete_monolith`; the runtime stores them as `material=concrete` plus `material_concrete`.
  - Includes `region_slugs[]` for the building's current region memberships.
  - Cache: `Cache-Control: private, no-cache`, `ETag`, `Last-Modified` (if known).
- `POST /api/building-info`
  - Submits or updates a user building edit.
  - Uses the same merged field vocabulary as `GET /api/building-info/:osmType/:osmId`.
  - Request body may include `roofShape`, which maps to the OSM `roof:shape` tag and is also allowed for `building:part` edits.
  - Requires CSRF for session-authenticated writes.
- `GET /api/style-overrides`
  - Public list of active style-region override rules used by the frontend style picker.
  - Returns `{ items[] }`, where each item contains `id`, `region_pattern`, `style_key`, `is_allowed`.
  - Cache: `Cache-Control: public, max-age=60`.
- `GET /api/data/regions/:regionId/pmtiles`
  - Region-specific PMTiles binary stream.
  - Supports `Range`, `If-None-Match`, `If-Modified-Since`.
- `GET /api/contours-status`
  - Total contours + last update timestamp.
  - Cache: `Cache-Control: public, max-age=60`, `ETag`, `Last-Modified` (if available).

## Building lists

Lists are editorial records, separate from building edits and OSM synchronization. A category groups editions of a series. A list can also stand alone with `categoryId: null`. A building may appear once per list and can have different results, commentary and photos in other editions.

- `GET /api/building-lists` returns `{ categories, lists, entries }` to everyone. It includes published lists, their entries and only categories represented by those lists.
- `GET /api/admin/building-lists` includes drafts and empty categories. The entire admin namespace requires an administrator. A regular account with building edit permission is insufficient.
- All records have a UUID `id` and integer `version`. Join the arrays using `list.categoryId` and `entry.listId`. Group entries by `(osmType, osmId)` when showing all editions on the map. The same building can have several results across editions.
- Entries also contain `buildingName`, `available`, `lon`, `lat` and `photos[]` with `{ id, url, caption }`. Missing contours retain their editorial data with `available: false` and null coordinates. Skip them on the map.

Administrators create records with `POST /api/admin/building-lists/:resource`, update one or more editable fields with `PUT /api/admin/building-lists/:resource/:id`, and remove records with `DELETE /api/admin/building-lists/:resource/:id?version=N`. Omitted fields on update retain their values. Include `x-csrf-token` on all writes and the current `version` in the JSON body for updates. Write responses return `{ id, version }`. A stale version returns `409 ERR_LIST_STALE`. Fetch the latest catalog before retrying.

| Resource     | Writable fields and constraints                                                                                                                                                                                                                                                                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `categories` | Required `title` (180 characters, unique after trimming and case normalization), optional `description` (5000). A nonempty category cannot be deleted.                                                                                                                                                                                                            |
| `lists`      | Required `title` (180), optional `categoryId`, `description` (5000), `edition` (48), `period` (64), `published` (defaults to false). The title, edition and period must be unique together within a category. Number and period are free text, for example `XII` and `2021–2022`.                                                                                 |
| `entries`    | Required on creation and immutable afterward: `listId`, `osmType` (`way` or `relation`), `osmId` (positive integer for an existing building). Optional `title` (180), `description` (5000), `nomination` (180), `status` (`participant` by default, `nominee` or `winner`), `rank` (null or 1–9999). Status and place are independent. Shared places are allowed. |

When deleting a list also pass the admin catalog's current `contentRevision` as a query parameter. A changed set of entries or photo edits makes that snapshot stale and the server responds with 409. This check prevents cascading deletion of work added by another editor.

### Entry photos

- `POST /api/admin/building-lists/entries/:id/photos?version=N&caption=...` accepts raw image bytes, one file per request, with an optional URL-encoded caption (320 characters). Maximum 12 photos per entry, 20 MiB and 64 million pixels per file. JPEG, PNG, WebP, GIF, AVIF and TIFF are decoded and re-encoded as WebP. The longest side is limited to 2560 pixels.
- `PUT /api/admin/building-lists/entries/:id/photos/:photoId` accepts `{ version, caption }`. `DELETE /api/admin/building-lists/entries/:id/photos/:photoId?version=N` removes the photo. All photo changes use and increment the **entry** version. Upload responses additionally include `photoId`.
- Use the catalog's `url` for the image or append `?size=thumb` for a 480-pixel preview. `GET /api/building-lists/photos/:photoId` checks publication on every request. Hidden photos return `404`. Administrators can use `GET /api/admin/building-lists/photos/:photoId` for drafts.
- Removing an entry deletes its photos. Removing a list deletes its entries and their photos. Unpublishing preserves all content.
- An upload with `replaceId` replaces an existing photo of this entry atomically, including at the 12-image limit. A failed validation preserves the previous photo. Use the new `photoId` from the response.
- Photo reads have separate per-IP limits of 600 thumbnails and 120 originals per minute.

### Map links

Open the catalog at `/lists`, all editions at `/lists/category/{categoryId}` or a single edition or standalone list at `/lists/{listId}`. The same routes work under `/app`. IDs stay valid after renaming or moving lists. The optional `entry` and `result` query parameters select an entry and a result filter. Shared links omit unrelated map and account parameters. Existing map links with `list` or `category` query parameters still open the corresponding view.

## Auth/admin/account

- `GET /api/me`
- `POST /api/login`, `POST /api/logout`
- `POST /api/register/start`, `POST /api/register/confirm-code`, `POST /api/register/confirm-link`
- `POST /api/password-reset/request`, `POST /api/password-reset/confirm`
- `POST /api/account/profile`, `POST /api/account/change-password`
- `GET /api/admin/users`, `GET /api/admin/users/:email`, `GET /api/admin/users/:email/edits`
- `POST /api/admin/users/edit-permission`, `POST /api/admin/users/role`
- `GET /api/admin/app-settings/general`
  - Returns DB-backed general runtime settings.
  - `general` includes `appDisplayName`, `appBaseUrl`, `registrationEnabled`, `userEditRequiresPermission`, `metricsToken`, `basemapProvider`, `maptilerApiKey`, `customBasemapUrl`, and `customBasemapApiKey`.
- `POST /api/admin/app-settings/general`
  - Saves the same `general` payload as above.
  - `basemapProvider` supports `carto`, `maptiler`, and `custom`.
  - When `basemapProvider=maptiler`, `maptilerApiKey` is required.
  - When `basemapProvider=custom`, `customBasemapUrl` is required and `customBasemapApiKey` is optional.
- `GET /api/admin/app-settings/smtp`
- `POST /api/admin/app-settings/smtp`
- `POST /api/admin/app-settings/smtp/test`
- `GET /api/admin/app-settings/data`
  - Returns DB-backed data settings summary, bootstrap state, and current regions.
  - Also returns filter-tag allowlist config plus raw available tag keys from the current DB cache for admin UI.
  - Also returns filter presets config for admin (`filterPresets.source`, `filterPresets.items[]`).
  - Region items include curated extract metadata (`extractSource`, `extractId`, `extractLabel`, `extractResolutionStatus`, `extractResolutionError`), storage metadata (`pmtilesBytes`, `dbBytes`, `dbBytesApproximate`), and the last locally known source-version fields (`sourceDataUpdatedAt`, `latestSourceDataUpdatedAt`, `upstreamCheckedAt`, `upstreamStatus`, `upstreamError`, `updateAvailable`).
  - `sourceDataUpdatedAt` records the source cut actually applied by the completed sync, including the replication cursor; it remains `null` when that cut is unknown. `latestSourceDataUpdatedAt` is the last checked upstream cut, not proof that it has been imported.
  - The endpoint intentionally avoids live upstream checks for every region so the admin list can load quickly even with many regions.
  - `filterTags` includes `source`, `allowlist`, `defaultAllowlist`, `availableKeys`, `updatedBy`, `updatedAt`.
  - `filterPresets.items[]` includes `id`, `key`, `name`, `nameI18n`, `description`, `layers[]`, `createdAt`, `updatedAt`, `updatedBy`.
- `POST /api/admin/app-settings/data/filter-tag-allowlist`
  - Master-admin only.
  - Body: `{ allowlist: ["building", "height", ...] }`.
  - Saves the explicit allowlist used by public filter-tag suggestions. Match rules still validate key length and operators independently.
- `GET /api/admin/app-settings/data/filter-presets`
  - Master-admin only.
  - Returns `{ ok, source, items[] }` where each item is a persisted filter preset.
- `POST /api/admin/app-settings/data/filter-presets`
  - Master-admin only.
  - Upserts one filter preset.
  - Body: `{ preset: { id?, key, name?, nameI18n?, description?, layers[] } }`.
  - `nameI18n` is an object like `{ en: "Building levels", ru: "Этажность" }`; at least one name value must be provided (`name` or `nameI18n.*`).
  - `layers[]` uses the same structure as map `buildingFilterLayers[]`: `id`, `color`, `priority`, `mode`, `rules[]`.
- `DELETE /api/admin/app-settings/data/filter-presets/:id`
  - Master-admin only.
  - Deletes one persisted filter preset by id.
- `GET /api/admin/app-settings/data/regions`
  - Returns region list for admin UI.
  - Region payload mirrors admin data summary items, including extract-resolution fields plus cached storage stats `pmtilesBytes`, `dbBytes`, `dbBytesApproximate`.
- `GET /api/admin/app-settings/data/regions/upstream-status`
  - Master-admin only.
  - Query: `ids=1,2,3` and optional `force=true`.
  - Returns live upstream status only for the requested region ids, so the admin UI can lazily refresh the visible page and the selected region without blocking the initial list load.
  - OSM France and Geofabrik freshness comes from their trusted regional replication feeds derived from the curated catalog. A daily PBF modification time does not hide newer regional changes. Checks use a short-lived cache unless `force=true`.
- `POST /api/admin/app-settings/data/regions`
  - Creates or updates a region.
  - Existing region `id` stays stable; `name` and `slug` can be updated after creation.
  - Supported source type: `sourceType=extract`.
  - Request body uses curated extract fields (`extractSource`, `extractId`, `extractLabel`) plus sync settings.
  - Standard create flow is driven by the curated admin region catalog; there is no runtime extract-search/resolve endpoint in the normal UI flow.
  - On save, server validates the selected curated extract against the repository manifest. Managed syncs only run for regions whose stored `extractResolutionStatus` is `resolved`.
- `DELETE /api/admin/app-settings/data/regions/:regionId`
  - Deletes a region, its PMTiles archive, region memberships, sync runs, and orphan contours no longer referenced by any region.
  - After database deletion, attempts to remove managed source-cache files for deleted regions, including cascaded descendants. Cleanup waits for source/import locks; failures are logged and retried on later region deletions.
  - Regions in `queued` or `running` state cannot be deleted.
- `GET /api/admin/app-settings/data/regions/:regionId/runs`
  - Returns paginated sync runs for the region.
  - Supports `page` and `limit` query parameters. `limit` defaults to 20 and is capped at 200.
  - Response includes `total`, `page`, `pageSize`, `pageCount`, and `items`.
  - Run items include storage metadata captured during sync (`pmtilesBytes`, `dbBytes`, `dbBytesApproximate`) plus feature counters (`importedFeatureCount`, `activeFeatureCount`, `orphanDeletedCount`).
  - `dbBytesApproximate=true` means the stored DB size is an estimate rather than an exact byte count.
- `POST /api/admin/app-settings/data/regions/:regionId/sync-now`
  - Queues region sync in the single managed queue.
  - Manual syncs queue immediately without waiting for an upstream freshness probe. The worker validates its committed source cache, requests missing regional diffs when possible, and downloads a full regional PBF for bootstrap or recovery when needed.
  - An unchanged source still allows repair of missing/stale PMTiles and pending search maintenance; manual sync does not force a full download.
  - Returns `400` when the region cannot be queued, for example if the id is invalid, the region is disabled, or its curated extract is unresolved.
- `POST /api/admin/app-settings/data/regions/:regionId/sync-cancel`
  - Master-admin only.
  - Requests cancellation of the region's queued or running sync. Running syncs have their entire worker process tree terminated (graceful SIGTERM/taskkill, then SIGKILL fallback after 10s); queued syncs are dropped from the queue.
  - On success the affected run transitions to status `abandoned` and the region returns to its previous state. The response body contains `{ cancelled, target }` where `target` is `running`, `queued`, or `none`.
  - Returns `503` when the managed sync queue is not available in the current runtime mode.
  - While a sync is active, the run row exposes live stage metadata (`stage`, `stageProgress`, `stageDetail`, `stageUpdatedAt`, `cancelRequested`) that the admin UI polls to render a progress bar and cancel button.
- `GET /api/admin/app-settings/osm`
  - Master-admin only.
  - Returns OSM sync settings, connection state, and OAuth capability metadata for the `Admin -> Send to OSM` tab.
- `POST /api/admin/app-settings/osm`
  - Master-admin only.
  - Saves OSM OAuth2 client settings and encrypted token material.
- `POST /api/admin/app-settings/osm/oauth/start`
  - Master-admin only.
  - Starts the OAuth2 authorization-code flow and returns the provider authorize URL plus `state`.
  - Requires OSM client ID, client secret, and redirect URI to be configured.
  - Returns explicit `OSM_SYNC_*` error codes when required OAuth settings are missing.
- `GET /api/admin/app-settings/osm/oauth/callback`
  - Master-admin only.
  - OAuth callback endpoint used by OpenStreetMap to exchange `code` + `state` for access tokens.
  - On success, the route redirects back to `/admin/osm`.
- `GET /api/admin/osm-sync/candidates`
  - Returns building-level sync candidates grouped by `osm_type` + `osm_id`.
  - Includes local merge state, sync status, last sync timestamps, current contour snapshot data, and a precomputed `displayAddress` for the list identity cell.
  - Supports `sync=active|archived|all`, `page`, and `limit` query parameters. `limit` defaults to 20 in the UI.
  - Response includes `total`, `page`, `pageSize`, `pageCount`, and `items`.
  - Candidates with `syncStatus` set to `synced` or `cleaned` are read-only archive rows, are shown only in the archive section of the admin UI, and are excluded from bulk sync selection.
  - If a building receives a newer accepted / partially accepted edit after an earlier sync, the queue reactivates that building and shows the newest non-read-only edit state instead of keeping the old synced history in the archive.
- `GET /api/admin/osm-sync/candidates/:osmType/:osmId`
  - Returns a detailed preflight snapshot for one building, including current live OSM state, local desired state, and drift/conflict diagnostics.
  - OAuth connection metadata is not included here; use `GET /api/admin/app-settings/osm` for OSM settings and connection state.
- `POST /api/admin/osm-sync/candidates/sync`
  - Master-admin only.
  - Accepts `{ items: [{ osmType, osmId }, ...] }` and publishes the selected building groups in one OSM changeset.
  - Marks synced edit rows with a shared changeset id and per-building summary metadata.
- `POST /api/admin/osm-sync/candidates/:osmType/:osmId/sync`
  - Master-admin only.
  - Publishes the merged local building state to OSM after preflight drift checks.
  - Marks the linked accepted/partially accepted edit rows as synced and stores the returned changeset id / compact summary in edit history.
  - Returns `409 OSM_SYNC_ALREADY_PUBLISHED` for building groups that were already synchronized and are read-only.
- `GET /api/admin/building-edits`, `GET /api/admin/building-edits/:editId`
  - `GET /api/admin/building-edits` accepts `status`, `sync`, `user`, `q`, `from`, `to`, `page`, and `limit` query parameters and returns paginated raw edit rows ordered newest-first.
  - `sync=active` returns editable rows, `sync=archived` returns read-only rows with `syncStatus` of `synced` or `cleaned`.
  - The list response includes `total`, `page`, `pageSize`, `pageCount`, `items`, and `authors[]` for the user filter dropdown.
  - Edit history items include sync metadata when available: `syncStatus`, `syncAttemptedAt`, `syncSucceededAt`, `syncCleanedAt`, `syncChangesetId`, `syncSummary`, `syncError`.
- `POST /api/admin/building-edits/:editId/reject`, `POST /api/admin/building-edits/:editId/merge`
- `POST /api/admin/building-edits/bulk-merge`
  - Admin-only bulk accept for multiple pending edit rows selected in the moderation table.
  - Body: `{ editIds: [1, 2, ...], force?: boolean, comment?: string }`.
  - Each selected edit is processed independently through the same merge path as the single-edit action, so already-processed rows can fail without aborting the rest of the batch.
- `POST /api/admin/building-edits/:editId/reassign`
- `DELETE /api/admin/building-edits/:editId`
  - Master-admin only.
  - `pending`, `rejected`, `superseded`: deletes only the edit history row.
  - `accepted`, `partially_accepted`: deletes the edit row and the linked `local.architectural_info` record only when no other accepted edit points to the same building.
  - Returns `409 EDIT_DELETE_SHARED_MERGED_STATE` when merged local data is already shared with other accepted edits for the same OSM object.
  - Returns `409 EDIT_SYNC_LOCKED` for rows that are already synchronized and treated as read-only.
- `GET /api/admin/style-overrides`
  - Admin-only list of style-region override rules.
- `POST /api/admin/style-overrides`
  - Admin-only create/update for a style-region override rule.
  - Body: `{ override: { region_pattern, style_key, is_allowed } }`.
- `DELETE /api/admin/style-overrides/:id`
  - Admin-only delete for a style-region override rule.
- `GET /api/account/edits`, `GET /api/account/edits/:editId`
  - Account history uses the same sync metadata fields as admin edit details and keeps them visible after local overwrite cleanup.
  - `GET /api/account/edits` accepts `status`, `q`, `from`, `to`, `page`, and `limit` query parameters and returns paginated building groups ordered from newest to oldest.
  - The list response includes `total`, `page`, `pageSize`, `pageCount`, and `items`.
- `DELETE /api/account/edits/:editId`
  - Current-user only.
  - Withdraws one of the user's own `pending` edits before moderation and removes that history row.
  - Returns `403 EDIT_ACCESS_DENIED` when the edit belongs to another user.
  - Returns `409 EDIT_NOT_PENDING` when the edit has already been moderated or withdrawn.

## Runtime config payload

- `GET /app-config.js`
  - Returns `window.__ARCHIMAP_CONFIG`.
  - `hasPublishedBuildingLists` is true if at least one list is published. Drafts and empty categories never enable public navigation. Admins can open the list editor even when the flag is false.
  - Includes `basemap: { provider, maptilerApiKey, customBasemapUrl, customBasemapApiKey }`.
  - Invalid `maptiler` runtime config without a key is normalized back to `carto` so the client map still boots.
  - Invalid `custom` runtime config without a basemap URL is normalized back to `carto` so the client map still boots.
  - Custom basemap TileJSON and tile requests are served through same-origin routes; sprite and glyph assets come from local static files.
  - Multi-region payload adds `buildingRegionsPmtiles[]`, each item containing:
    - `id`
    - `slug`
    - `name`
    - `url`
    - `sourceLayer`
    - `bounds`
    - `pmtilesMinZoom`
    - `pmtilesMaxZoom`
    - `lastSuccessfulSyncAt`

## Cache semantics

- Conditional GET:
  - `If-None-Match` -> `304` when ETag matches.
  - `If-Modified-Since` -> `304` when resource not newer.
- JSON responses can be compressed:
  - `Content-Encoding: br|gzip` when `Accept-Encoding` allows and payload is large enough.

## Error model

- Validation errors: `400`.
- Unauthorized/forbidden: `401` / `403`.
- Not found: `404`.
- Rate limit: `429` + `Retry-After`.
- Internal errors: `500` with sanitized message (no stack trace leak in prod).
- JSON error responses use the normalized shape `{ code, error }`.
- `code` is the stable integration contract for frontend i18n and client logic.
- `error` is sanitized backend text and should be treated as a fallback/debug field, not as the primary user-facing localization source.

## CSRF scope

- `x-csrf-token` is required for session-authenticated mutating routes (`/api/logout`, `/api/account/*`, `/api/building-info`, `/api/admin/**`).
- `POST /api/login`, registration, and password-reset flows do not require CSRF.
