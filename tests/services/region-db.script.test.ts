const test = require('node:test');
const assert = require('node:assert/strict');
const { compatibleGeos } = require('../../scripts/region-sync/native-export');

const {
  buildPostgresRegionExportQuery,
  buildPostgresRegionBaseGeojsonExportQuery,
  buildPostgresRegionGeojsonExportQuery,
  buildPostgresRegionRemainderGeojsonExportQuery
} = require('../../scripts/region-sync/region-db');

test('buildPostgresRegionExportQuery avoids server-side remainder geometry work', () => {
  const sql = buildPostgresRegionExportQuery();

  assert.match(sql, /FROM public\.data_region_memberships drm/i);
  assert.match(sql, /JOIN osm\.building_contours bc/i);
  assert.match(sql, /ST_AsGeoJSON\(bc\.geom\)::text AS geometry_json/i);
  assert.doesNotMatch(sql, /ST_Difference/i);
  assert.doesNotMatch(sql, /building_remainders/i);
  assert.doesNotMatch(sql, /UNION ALL/i);
});

test('buildPostgresRegionBaseGeojsonExportQuery streams base features from the temp part table', () => {
  const sql = buildPostgresRegionBaseGeojsonExportQuery();

  assert.match(sql, /FROM public\.data_region_memberships drm/i);
  assert.match(sql, /JOIN osm\.building_contours bc/i);
  assert.match(sql, /pg_temp\.region_export_parts_tmp/i);
  assert.match(sql, /render_hide_base_when_parts/i);
  assert.ok(sql.includes("ST_Relate(part.geom, rm.geom, '2********')"));
  assert.match(sql, /ST_Covers\(outline.geom, rm.geom\)/);
  assert.doesNotMatch(sql, /NOT LIKE .*roof:shape/i);
  assert.match(sql, /count\(\*\) = 1 THEN min\(outline.tags_json\)/);
  assert.doesNotMatch(sql, /WITH region_members AS/i);
  assert.doesNotMatch(sql, /ST_Difference/i);
  assert.doesNotMatch(sql, /UNION ALL/i);
});

test('buildPostgresRegionRemainderGeojsonExportQuery derives building remainders from the temp part table', () => {
  const sql = buildPostgresRegionRemainderGeojsonExportQuery();

  assert.match(sql, /FROM public\.data_region_memberships drm/i);
  assert.match(sql, /JOIN osm\.building_contours bc/i);
  assert.match(sql, /pg_temp\.region_export_parts_tmp/i);
  assert.match(sql, /ST_Difference\(b\.geom, part_union\.geom\)/i);
  assert.ok(sql.includes("ST_Relate(part.geom, b.geom, '2********')"));
  assert.ok(sql.includes('ST_Collect(part.geom ORDER BY part.osm_type, part.osm_id)'));
  assert.match(sql, /building_remainder/i);
  assert.match(sql, /render_hide_base_when_parts/i);
  assert.doesNotMatch(sql, /WITH region_members AS/i);
});

test('native export reuses selected parent matches for hide flags and both remainder paths', () => {
  const options = { matched: true, selectedFeatures: true };
  const base = buildPostgresRegionBaseGeojsonExportQuery(options);
  const local = buildPostgresRegionRemainderGeojsonExportQuery({ ...options, native: true });
  const database = buildPostgresRegionRemainderGeojsonExportQuery(options);
  assert.match(base, /FROM pg_temp\.region_export_selected_tmp bc/);
  assert.match(base, /LEFT JOIN pg_temp\.region_export_matches_tmp matches/);
  assert.match(base, /matches\.osm_id IS NOT NULL/);
  assert.match(base, /ST_Covers\(outline.geom, rm.geom\)/);
  assert.match(local, /ST_AsBinary\(b.geom\), ST_AsBinary\(matches.parts\)/);
  assert.doesNotMatch(local, /ST_Difference|ST_AsGeoJSON/);
  assert.match(database, /ST_UnaryUnion\(matches.parts\)/);
  assert.match(database, /ST_Difference\(b.geom, part_union.geom\)/);
  for (const sql of [local, database]) {
    assert.match(sql, /FROM pg_temp\.region_export_matches_tmp matches/);
    assert.doesNotMatch(sql, /data_region_memberships|ST_Relate/);
  }
});

test('only known matching GEOS major and minor versions can use native overlay', () => {
  const version = '3.15.0-CAPI-1.21.0';
  assert.equal(compatibleGeos(version, '3.15.1-CAPI-1.21.1'), true);
  for (const other of [null, '', 'unknown', '3', '3.1', '3.11.0', '4.15.0', '3.150.1']) {
    assert.equal(compatibleGeos(version, other), false);
    assert.equal(compatibleGeos(other, version), false);
  }
  assert.equal(compatibleGeos(undefined, undefined), false);
});

test('buildPostgresRegionGeojsonExportQuery remains a compatibility wrapper for combined export', () => {
  const sql = buildPostgresRegionGeojsonExportQuery();

  assert.match(sql, /pg_temp\.region_export_parts_tmp/i);
  assert.match(sql, /UNION ALL/i);
  assert.match(sql, /ST_Difference\(b\.geom, part_union\.geom\)/i);
  assert.match(sql, /building_remainder/i);
  assert.match(sql, /render_hide_base_when_parts/i);
  assert.doesNotMatch(sql, /WITH region_members AS/i);
});
