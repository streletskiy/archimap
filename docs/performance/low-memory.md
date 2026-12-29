# Regional sync on a two-core Linux host

Use [the small-host override](../../docker-compose.low-memory.yml) with the matching application image and the main Compose file. The web server, sync worker, osm2pgsql, Redis and PostGIS all run locally. The worker runs one region at a time. Use a prebuilt image to keep compiler and frontend build workloads off the VPS.

```sh
docker compose -f docker-compose.yml -f docker-compose.low-memory.yml config --quiet
docker compose -f docker-compose.yml -f docker-compose.low-memory.yml up -d --no-build
docker compose -f docker-compose.yml -f docker-compose.low-memory.yml exec sync-worker manby --version
docker compose -f docker-compose.yml -f docker-compose.low-memory.yml exec sync-worker archimap-geo --version
```

Keep using the same two files on subsequent Compose operations. Prepare the normal [production settings](../dev/env.md) first, including the matching application image, base URL, session secret and database credentials. Follow [the engine switch procedure](../runbook.md#switching-the-pmtiles-engine) to retire an existing Java container. The Planetiler rollback profile needs a larger budget.

| Service                         | Limit in MiB | Settings                                                                             |
| ------------------------------- | -----------: | ------------------------------------------------------------------------------------ |
| Web                             |          288 | Four database connections in the main pool                                           |
| Sync worker and child processes |          512 | Manby, one thread, `192M` budget                                                     |
| osm2pgsql                       |          384 | One job, 160 MB node cache, slim mode                                                |
| PostgreSQL with PostGIS         |          576 | 96 MB shared buffers, 2 MB work memory, 48 MB maintenance memory, no parallel gather |
| Redis                           |           64 | 24 MB data limit, no eviction, persistence enabled                                   |

The limits add up to 1,824 MiB, leaving 224 MiB of a 2 GiB allocation for the kernel, Docker and other services if every container reaches its limit. The override disables container swap. Check the actual RAM visible in Linux, existing Redis usage and free disk space before switching. Redis rejects writes at its data limit. Preserve headroom for database WAL, staging tables, the source cache, a complete NDJSON export, sort files and simultaneous old and new archives. Keep the scratch volume on local disk. A small machine should avoid concurrent backups, manual rebuilds and unrelated builds during imports.

## Local nginx for PMTiles

To serve ranges with nginx, add [the nginx override](../../docker-compose.nginx.yml) last. Use a matching application image and a recent Compose v2 with support for `!reset`. Make sure the worker can write `./data/cache` and `./data/regions` and UID 1000 can read them. Create both directories as the worker user before first launch. Keep the existing TLS frontend on the host. It must replace untrusted forwarding headers with the real client IP and scheme. Set `TRUST_PROXY=true` when using this trusted frontend.

```sh
docker compose -f docker-compose.yml -f docker-compose.low-memory.yml -f docker-compose.nginx.yml config --quiet
docker compose -f docker-compose.yml -f docker-compose.low-memory.yml -f docker-compose.nginx.yml up -d --no-build
curl -sS -o /dev/null -D - -H 'Range: bytes=0-126' "http://127.0.0.1:${PORT:-3252}/admin-regions.pmtiles"
```

With a published archive, expect `206`, `Content-Range: bytes 0-126/…` and 127 bytes. Use the actual host port if it differs from the shell default. Only nginx publishes a port, on loopback. The app remains reachable over the private Compose network. The sixth container has a 32 MiB cap and half a CPU. This brings the combined memory limits to 1,856 MiB, leaving 192 MiB of 2 GiB for everything else. Monitor actual host memory, especially on a VPS that also runs a TLS proxy.

[nginx](../../docker/pmtiles-nginx.conf.template) replaces the internal request header. The app chooses the current archive, checks the region and validates the range. On eligible GETs it returns an internal `X-Accel-Redirect`. nginx opens only the approved file on a read-only mount with `sendfile`, no gzip and no open file cache. Conditional requests, HEAD, very large integer offsets, the bundled fallback and application errors stay in Node. Direct requests to the internal location return 404. Keep the browser URLs, cache policy, ETags and partial archive updater unchanged.

Use all three files for subsequent operations. To revert locally, remove the proxy before republishing the app on the same host port.

```sh
docker compose -f docker-compose.yml -f docker-compose.low-memory.yml -f docker-compose.nginx.yml stop tile-proxy
docker compose -f docker-compose.yml -f docker-compose.low-memory.yml -f docker-compose.nginx.yml rm -f tile-proxy
docker compose -f docker-compose.yml -f docker-compose.low-memory.yml up -d --no-build
```

## What runs in Rust

- The image contains Manby 0.2.22 with a pinned release checksum for Linux amd64 and arm64. It builds regional archives, replacement tiles and the administrative coverage map. Regional builds use 13 bits of detail at maximum zoom when that zoom is at most 19. This gives narrow facade parts more room on the MVT coordinate grid when the map zooms past the last tile level.
- [archimap-geo](../../native/archimap-geo) reads PostgreSQL binary COPY streams over stdin. It converts tags, inherited appearance, heights and filter fields, writes NDJSON and reports counts and bounds. Node passes the shared style constants and streams the output with backpressure. A failed stage aborts publication.
- The exporter materializes matching parent and part groups once per transaction, including parts outside the requested tile window. With matching GEOS major and minor versions, Rust uses GEOS for union and difference on full-precision WKB. If the versions differ or cannot be identified, PostGIS computes the remainders. Set `ARCHIMAP_GEO_BIN=` to run the TypeScript exporter. Changing exporter or engine forces a full tile build at the next synchronization.
- The worker streams regional OSC downloads through Node or `archimap-geo validate-osc`. Both paths check gzip integrity, the XML envelope and size limits while saving the original bytes. Osmium parses and applies the complete ordered files. A failed download or validator cancels the batch.
- The database still owns canonical state, spatial indexes, search and filter dictionaries. Large imports refresh planner statistics before export. Search rebuilds lock pending rows without sending every key to Node. Full filter dictionary repair stays in PostgreSQL. The existing osmium and osm2pgsql binaries handle OSM parsing and replication. The TypeScript worker retains locking, source checks, cancellation and atomic publication.

For local development install Rust and GEOS development headers, run `cargo build --release --locked --manifest-path native/archimap-geo/Cargo.toml`, and set `ARCHIMAP_GEO_BIN` to the absolute binary path. Install Manby on PATH or set `MANBY_BIN`. See [PMTiles](pmtiles.md) for the patching and reuse rules.

## Measurement method

The comparison uses local Linux containers on Docker Desktop and frozen PBF inputs. Each run starts with a migrated database and processes Moscow, Nizhny Novgorod Oblast and Moscow Oblast in order. The clock includes reading and hashing the local PBF, osm2pgsql, applying canonical changes, exporting geometry, building and publishing the archive, and completing search and filter maintenance. Network downloads, replication and one-time container startup are excluded.

The baseline uses revision `8d91b9f` with Planetiler and the TypeScript exporter. Its PostgreSQL ceiling was reduced to 3 GiB for the test host. The baseline counts the command runner, PostgreSQL, osm2pgsql and Java. The small-host run pins all five services to the same two logical CPUs, includes the running web and worker processes and disables swap. The worker can drain search changes while tiles build. These are configuration-level comparisons. CPU time is the sum of sampled cgroup usage deltas. Peak memory is the largest simultaneous sum of cgroup `memory.current`, sampled about every two seconds, including charged file cache. A sample can miss brief peaks. Linux host memory and the Docker daemon are outside these numbers.

The final Moscow measurement was repeated from an empty database after increasing Manby's maximum-zoom precision. The other regions used the same updated builder on the sequential test stack. A second isolated stack, export comparisons and development checks shared the host for parts of the run. The two-core restriction applies to each small-host stack. Treat elapsed times as single observations, especially for disk-heavy stages.

## Isolating the Rust export

On one PostgreSQL database after all three imports, both exporters read the same regional memberships. A one-core, 512 MiB command container ran each pair in sequence. The SHA-256 digests of the **entire NDJSON files** matched within every pair. The Moscow row count differs slightly from the initial import because overlapping regions can update shared geometries.

| Region                 | Exported rows including remainders | TypeScript, seconds | Rust, seconds |
| ---------------------- | ---------------------------------: | ------------------: | ------------: |
| Moscow                 |                            434,504 |               32.23 |         18.28 |
| Nizhny Novgorod Oblast |                            744,211 |               21.49 |          8.35 |
| Moscow Oblast          |                          1,784,367 |               79.82 |         22.31 |
| Total                  |                          2,963,082 |              133.54 |         48.93 |

These timings include database work and writing the intermediate file. The Rust path also changes how PostgreSQL finds and reuses parent and part matches. The measurement combines both changes. The final MVT archives differ from Planetiler because the two builders quantize and retain geometry differently.

## Whole pipeline results

| Region                       | Input contours | Time in seconds, before → after | CPU seconds, before → after | Peak MiB, before → after | Archive MB, before → after |
| ---------------------------- | -------------: | ------------------------------: | --------------------------: | -----------------------: | -------------------------: |
| Moscow                       |        433,084 |                   117.2 → 137.7 |               158.6 → 150.4 |            3,563 → 1,195 |              70.38 → 80.66 |
| Nizhny Novgorod Oblast       |        744,021 |                   163.0 → 144.2 |               212.5 → 180.4 |            4,531 → 1,299 |            108.47 → 119.18 |
| Moscow Oblast                |      1,783,575 |                   586.9 → 358.8 |               705.8 → 416.1 |            4,787 → 1,251 |            247.07 → 286.85 |
| Sum or largest observed peak |      2,960,680 |                   867.1 → 640.7 |             1,076.9 → 746.9 |            4,787 → 1,299 |            425.92 → 486.69 |

Manby trades build time and archive size for higher coverage and a much smaller runtime footprint. Time inside the tile builder alone rose from 87.2 to 138.7 seconds. The complete pipeline benefited from the new geometry query plan and overlapping search maintenance. The largest gain came from Moscow Oblast, where export fell from 283.7 to 33.6 seconds. Local PBF extraction in that region rose from 44.0 to 103.4 seconds. Even with the improvements, a cold Moscow import took 20.5 seconds longer.

The five constrained services completed the measured imports without an OOM kill. The peak of summed anonymous memory was 550 MiB, compared to 916 MiB before. This excludes PostgreSQL shared memory and file cache. After the runs, a separate diagnostic client accidentally buffered complete archives inside the web container and was killed. The service did not restart. A separate client then read byte ranges and streamed all three complete files concurrently with the expected lengths. Keep bulk diagnostics outside the service memory budget.

After the imports both databases contained 2,771,445 distinct contours, 2,725,386 search rows and 1,253 filter keys. The pending search queue was empty. Verified unchanged inputs skipped import and tile generation in 1.26 to 2.20 seconds on the small configuration. This requires unchanged canonical coverage. Updates to a shared contour can invalidate another region's snapshot.

A local HTTP probe sent 480 requests during the import window, roughly one request per second across four paths. All succeeded. The 95th percentiles were 7.4 ms for the home page, 8.4 ms for contour status, 12.5 ms for a 16 KiB PMTiles range and 202.3 ms for search. The slowest search took 1.32 s. The sample exercises light traffic only. Session growth, concurrent users, disk contention, host services and production replication need their own capacity checks.

## Measuring building remainders

A separate run isolated the second export pass on 34,827 contours reconstructed from an existing NDJSON sample. The test used the exported coordinates and simplified building and part tags. After matching 1,221 parents to their parts once, it alternated the PostGIS fallback and the Rust WKB path five times each. Both used GEOS 3.15.0. Median time from the end of the base pass through writing the remainder file fell from **2.494 s to 1.516 s**. All ten passes emitted the same 316 remainder records, verified by file digest. This measures the geometry query, transfer and serialization together. The full regional export above separately verifies parity on the original database.

## Streaming replication files

The follow-up compares the previous buffered downloader with the new streaming path. All runs used local Linux containers with one CPU, 512 MiB, swap disabled, simulated HTTP responses and no external writes. Times and memory figures are medians of three trials per configuration. Anonymous memory was sampled every 5 ms across the command container and its children. The cgroup peak includes file cache. CPU time is the cgroup usage delta.

### Download, check and save only

The inputs are deterministic synthetic OSC files. Each batch repeats the same file at successive sequences. Up to eight requests run at once. The test compared every saved gzip byte against the input and stubbed the subsequent application step.

| Batch, compressed bytes per file | Validator | Elapsed ms, before → after |    CPU ms | Peak anonymous MiB | Cgroup peak MiB |
| -------------------------------- | --------- | -------------------------: | --------: | -----------------: | --------------: |
| 128 × 555                        | Node      |                  273 → 282 | 132 → 167 |            52 → 51 |         57 → 56 |
| 64 × 173,616                     | Node      |                  473 → 320 | 315 → 320 |            57 → 56 |         71 → 70 |
| 8 × 4,767,565                    | Rust      |                  877 → 854 | 788 → 852 |           129 → 65 |       137 → 102 |

Large batches use about half the anonymous memory at an 8% CPU cost. Tiny updates have extra stream overhead. In an exploratory run starting a Rust process per 173,616-byte file took 578 ms of CPU versus 326 ms for Node streams. The worker therefore uses Node up to 512 KiB of declared compressed input and Rust above it. For an unknown length it switches to Rust after 32 chunks or when the prefix exceeds 512 KiB. This cutoff is a conservative tuning choice.

### Complete source update

Each trial applied one synthetic 1,088,647-byte gzip containing 50,000 new nodes to a frozen regional PBF. Only the initial replication metadata and download were simulated. The measured interval includes checking the cached source, streaming the change, native `osmium apply-changes`, checking the resulting metadata, hashing and publishing the PBF. It excludes the initial cache fill, database import and tile rebuild. All 18 results matched the reference digest for their region and advanced to the expected sequence.

| Region                 | Elapsed s, before → after |           CPU s | Peak anonymous MiB | Cgroup peak MiB |
| ---------------------- | ------------------------: | --------------: | -----------------: | --------------: |
| Moscow                 |           11.061 → 11.166 | 11.005 → 11.154 |          134 → 133 |       241 → 240 |
| Nizhny Novgorod Oblast |             7.774 → 7.848 |   7.737 → 7.850 |          126 → 123 |       203 → 200 |
| Moscow Oblast          |           22.841 → 22.900 | 22.782 → 22.861 |          129 → 127 |       368 → 365 |

The sum of regional medians rose from 41.676 s to 41.914 s (+0.6%). The small differences are within the observed variation. Most of the time is spent outside OSC validation.

## Serving PMTiles locally

Three interleaved rounds compared the direct Node path and the nginx override on the same application, database, Redis and three regional archives. The services shared two logical CPUs. The client ran separately and warmed each connection before measuring eight concurrent keep-alive streams for ranges or three for full reads. The table shows medians across rounds. CPU covers the web service, PostgreSQL and nginx when used. This is a local HTTP test with warm files and no simultaneous sync or external TLS traffic.

| Requests per round     | Elapsed ms, Node → nginx |    Requests/s |            p95 ms |        CPU ms |
| ---------------------- | -----------------------: | ------------: | ----------------: | ------------: |
| 4,200 × 16 KiB         |            2,471 → 2,246 | 1,700 → 1,870 |       9.25 → 6.17 | 3,596 → 3,683 |
| 600 × 1 MiB            |              1,750 → 602 |     343 → 997 |     59.12 → 12.93 |   2,099 → 917 |
| 9 whole files, 1.46 GB |            2,312 → 1,168 |         4 → 8 | 1,342.80 → 666.87 |   2,417 → 567 |

The proxy itself used about 6 MiB of anonymous memory. The smallest ranges used 2.4% more CPU. The largest savings came from long transfers. Across 47 HTTP cases, the status, selected cache and security headers, range lengths and body checks passed, including disabled or missing regions, legacy names, invalid ranges, HEAD, conditional reads and direct internal path rejection. Replacing and restoring an archive while serving requests changed the ETag and returned the expected new bytes immediately. Temporarily removing the shared administrative file also verified the bundled fallback with a 206 response.

### Concurrent update and reads

In one additional run per path the source updater applied the same synthetic change to Moscow Oblast while the client read 8,400 small ranges followed by 1,200 large ranges. The updater, web, Redis, PostGIS and nginx shared the same two logical CPUs. The client ran separately.

| Metric                                   | Buffered source and Node | Streaming source and nginx |
| ---------------------------------------- | -----------------------: | -------------------------: |
| 16 KiB, p95                              |                  9.90 ms |                    9.58 ms |
| 1 MiB, p95                               |                 40.48 ms |                   13.87 ms |
| 1 MiB, requests per second               |                      311 |                        909 |
| PBF update                               |                 23.531 s |                   23.606 s |
| Updater peak anonymous memory            |                  135 MiB |                    129 MiB |
| Updater cgroup peak including file cache |                  512 MiB |                    474 MiB |

All range responses had the requested lengths and returned 206. The resulting PBF matched the reference. No service restarted or was killed by the OOM handler. File cache charging can vary between runs. This exercise covers the source update and simultaneous PMTiles reads. The earlier full import used five constrained services without nginx. A full rebuild under peak traffic on a physical 2 GiB VPS remains unmeasured.

## Map checks

Decoding 286,451 tiles across zooms 13 to 16 yielded 13,233,195 feature occurrences. Checks found no malformed rings, invalid OSM identity keys or incorrect feature IDs. The 11,515,303 matched occurrences had no differences in the property comparison after ignoring empty strings. Coordinates and clipping changed. At zoom 13 the regional totals include 1,414,641 additional building footprints. Regional totals include overlaps.

At zoom 16 all previously visible building parts were retained, including the narrow facade detail of relation 17912895. One object tagged as a house (way 68529685, 5.298 m by 0.019 m) and five regional occurrences of derived remainders disappeared. The four distinct remainders each cover less than 0.17 m². The source contours remain in PostgreSQL. A Chromium check on 300 selected centers at three zooms produced 541 correct selections with the previous controller and 900 with the updated controller on the same final archives. These were synthetic 2D clicks with highlight updates disabled between clicks.
