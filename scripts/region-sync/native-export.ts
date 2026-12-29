const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { pipeline } = require('node:stream/promises');
const { to: copyTo } = require('pg-copy-streams');
const colorNames = require('color-name');
const { BUILDING_FILLS, BUILDING_ROOF_SHAPES, LANDMARKS_FLOOR_M } = require('../../src/lib/shared/building-appearance');
const { DEFAULT_BUILDING_LEVEL_HEIGHT_METERS, DEFAULT_BUILDING_EXTRUSION_LEVELS } = require('../../src/lib/shared/building-height');

const style = JSON.stringify({
  ...BUILDING_FILLS,
  floor: LANDMARKS_FLOOR_M,
  shapes: BUILDING_ROOF_SHAPES,
  level: DEFAULT_BUILDING_LEVEL_HEIGHT_METERS,
  fallback_levels: DEFAULT_BUILDING_EXTRUSION_LEVELS,
  colors: Object.fromEntries(Object.entries(colorNames.default || colorNames).map(([name, rgb]) => [
    name,
    '#' + (rgb as number[]).map(n => n.toString(16).padStart(2, '0')).join('')
  ]))
});

// Column types are the wire contract with archimap-geo. COPY sends the exact
// PostGIS GeoJSON bytes, float8 bounds, and no credentials to the subprocess.
function baseCopyQuery(baseQuery) {
  return `SELECT osm_type::text, osm_id::bigint, tags_json::text, parent_tags_json::text,
    feature_kind::text, geometry_json::text, min_lon::float8, min_lat::float8,
    max_lon::float8, max_lat::float8, render_hide_base_when_parts::integer
    FROM (${baseQuery}) AS base_rows`;
}

function parseSummary(text, stage) {
  let summary;
  try {
    summary = JSON.parse(text);
  } catch {
    throw new Error(`Invalid archimap-geo ${stage} result`);
  }
  const { inputRows, importedFeatureCount, covered, bounds } = summary || {};
  if (![inputRows, importedFeatureCount, covered].every(n => Number.isSafeInteger(n) && n >= 0) ||
      importedFeatureCount > inputRows || covered > inputRows ||
      (stage === 'base' && (inputRows !== importedFeatureCount ||
        (inputRows > 0 && ![bounds?.west, bounds?.south, bounds?.east, bounds?.north].every(Number.isFinite))))) {
    throw new Error(`Inconsistent archimap-geo ${stage} result`);
  }
  return summary;
}

async function nativePass(client, executable, stage, query, outputPath, append = false) {
  const child = spawn(executable, [stage], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ARCHIMAP_GEO_STYLE: style }
  });
  let message = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { message = (message + chunk).slice(-2048); });
  await once(child, 'spawn');
  const done = once(child, 'close');
  // Consume both pipes concurrently. A failed stage must not block a COPY
  // transaction waiting for a reader or let a partial archive be published.
  const source = copyTo(`COPY (${query}) TO STDOUT WITH (FORMAT binary)`);
  const writing = pipeline(child.stdout, fs.createWriteStream(outputPath, {
    flags: append ? 'a' : 'w', highWaterMark: 1024 * 1024
  }));
  const reading = pipeline(source, child.stdin);
  try {
    // Attach error handlers before handing the stream to pg. Some clients
    // wrap query() in an async tracing hook and return a promise.
    await client.query(source);
    const [[code, signal]] = await Promise.all([done, reading, writing]);
    if (code !== 0) throw new Error(`archimap-geo ${stage} failed (${signal || code})`);
    return parseSummary(message, stage);
  } catch (error) {
    child.kill();
    source.destroy();
    await Promise.allSettled([done, reading, writing]);
    throw error;
  }
}

function compatibleGeos(nativeVersion, databaseVersion) {
  const series = value => /^(\d+\.\d+)(?:\.|-|$)/.exec(String(value || '').trim())?.[1];
  const nativeSeries = series(nativeVersion);
  return Boolean(nativeSeries && nativeSeries === series(databaseVersion));
}

async function exportNativeGeojson({ client, executable, baseQuery, remainderQuery, databaseRemainderQuery, outputPath }) {
  if (!path.isAbsolute(executable)) throw new Error('ARCHIMAP_GEO_BIN must be an absolute path');
  const base = await nativePass(client, executable, 'base', baseCopyQuery(baseQuery), outputPath);
  let importedFeatureCount = base.importedFeatureCount;
  if (base.covered > 0) {
    // GEOS overlay behavior can change between minor versions, even for
    // valid input. Keep the database authoritative if versions differ.
    const { rows } = await client.query('SELECT PostGIS_GEOS_Version() AS geos_version');
    const local = compatibleGeos(base.geosVersion, rows[0]?.geos_version);
    const remainder = local
      ? await nativePass(client, executable, 'remainders', remainderQuery, outputPath, true)
      : await nativePass(client, executable, 'base', baseCopyQuery(databaseRemainderQuery), outputPath, true);
    if (local && remainder.inputRows !== base.covered) throw new Error('Inconsistent region remainder candidates');
    importedFeatureCount += remainder.importedFeatureCount;
  }
  // Derived geometries are subsets of the base footprints.
  return { importedFeatureCount, bounds: base.bounds };
}

module.exports = { exportNativeGeojson, compatibleGeos };
