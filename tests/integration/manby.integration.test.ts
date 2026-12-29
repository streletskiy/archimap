const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { formatRenderedGeojsonFeatureLine } = require('../../scripts/region-sync/common');
const { buildPmtilesFromGeojson } = require('../../scripts/region-sync/pmtiles-builder');
const { patchPmtilesArchive, readPmtilesArchiveIndex } = require('../../scripts/region-sync/pmtiles-patch');
const { buildTilePatchPlan } = require('../../scripts/region-sync/tile-patch-plan');
const { ensureAdminRegionsPmtiles } = require('../../scripts/ensure-admin-regions-pmtiles');

const realManby = { skip: !process.env.MANBY_BIN, timeout: 60000 };

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archimap-manby-integration-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function polygon(west) {
  return {
    type: 'Polygon',
    coordinates: [[[west, 56], [west + 0.001, 56], [west + 0.001, 56.001], [west, 56.001], [west, 56]]]
  };
}

async function readFeatures(file, layer) {
  const frontend = path.resolve(__dirname, '../../frontend');
  const { PMTiles, tileIdToZxy } = require(require.resolve('pmtiles', { paths: [frontend] }));
  const { VectorTile } = require(require.resolve('@mapbox/vector-tile', { paths: [frontend] }));
  const { PbfReader } = require(require.resolve('pbf', { paths: [frontend] }));
  const bytes = fs.readFileSync(file);
  const archive = new PMTiles({
    getKey: () => file,
    async getBytes(offset, length) {
      return { data: Uint8Array.from(bytes.subarray(offset, offset + length)).buffer };
    }
  });
  const { entries } = await readPmtilesArchiveIndex(file);
  const features = [];
  for (const entry of entries) {
    const [z, x, y] = tileIdToZxy(entry.tileId);
    const tile = await archive.getZxy(z, x, y);
    const { layers } = new VectorTile(new PbfReader(new Uint8Array(tile.data)));
    assert.deepEqual(Object.keys(layers), [layer]);
    for (let i = 0; i < layers[layer].length; i++) {
      const feature = layers[layer].feature(i);
      assert.equal(feature.type, 3);
      assert.ok(feature.loadGeometry()[0].length >= 4);
      features.push({ z, id: feature.id, properties: feature.properties });
    }
  }
  assert.ok(features.length > 0);
  return features;
}

test('Manby preserves shared OSM ids, attributes and distant features through a real PMTiles patch', realManby, async t => {
  const dir = workspace(t);
  const feature = (type, id, west, kind, height) => {
    const row = JSON.parse(formatRenderedGeojsonFeatureLine(
      type, id, JSON.stringify(polygon(west)), kind, height, 0, 0, '{"building:levels":"4"}'
    ));
    row.properties.internal_only = 'excluded';
    return JSON.stringify(row) + '\n';
  };
  const group = height => feature('way', 100, 44, 'building', height) +
    feature('way', 100, 44.002, 'building_remainder', height) +
    feature('relation', 200, 44.004, 'building_part', height);
  async function build(name, contents) {
    const geojsonPath = path.join(dir, name + '.ndjson');
    const outputPath = path.join(dir, name + '.pmtiles');
    fs.writeFileSync(geojsonPath, contents);
    const result = await buildPmtilesFromGeojson({
      geojsonPath, outputPath, region: {}, env: { ...process.env, PMTILES_ENGINE: 'manby' }
    });
    assert.equal(result.engine, 'manby');
    return outputPath;
  }
  const basePath = await build('base', feature('way', 1, 10, 'building', 8) + group(12));
  const patchPath = await build('changes', group(18));
  const outputPath = path.join(dir, 'patched.pmtiles');
  const { dirtyTileIds } = buildTilePatchPlan({ dirtyBounds: [{ west: 44, east: 44.005, south: 56, north: 56.001 }] });
  const result = await patchPmtilesArchive({ basePath, patchPath, outputPath, dirtyTileIds });
  assert.ok(result.retainedTileCount > 0 && result.replacedTileCount > 0);
  const features = await readFeatures(outputPath, 'buildings');
  for (const { id, properties: p } of features) {
    assert.equal(id, p.osm_id * 2 + Number(p.osm_type === 'relation'));
    assert.equal(p.osm_key, `${p.osm_type}/${p.osm_id}`);
    assert.equal(p.render_height_m, id === 2 ? 8 : 18);
    assert.equal(p.filter_levels_num, 4);
    assert.ok(!Object.hasOwn(p, 'internal_only'));
  }
  for (let zoom = 13; zoom <= 16; zoom++) {
    const identities = new Set(features.filter(f => f.z === zoom).map(f => `${f.id}:${f.properties.feature_kind}`));
    assert.deepEqual([...identities].sort(), ['200:building', '200:building_remainder', '2:building', '401:building_part']);
  }
});

test('administrative startup upgrades legacy metadata once and preserves the region layer without GeoJSON ids', realManby, async t => {
  const dir = workspace(t);
  const previous = process.env.PMTILES_ENGINE;
  process.env.PMTILES_ENGINE = 'manby';
  t.after(() => {
    if (previous == null) delete process.env.PMTILES_ENGINE;
    else process.env.PMTILES_ENGINE = previous;
  });
  const inputPath = path.join(dir, 'admin.geojson');
  const outputPath = path.join(dir, 'admin.pmtiles');
  const properties = { Name: 'Region', Slug: 'region', Id: '123', RegionKind: 'region' };
  fs.writeFileSync(inputPath, JSON.stringify({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: { ...properties, DownloadUrl: 'excluded', StateUrl: 'excluded' },
      geometry: { type: 'Polygon', coordinates: [[[43, 55], [45, 55], [45, 57], [43, 57], [43, 55]]] } }]
  }));
  fs.writeFileSync(outputPath, 'old');
  fs.writeFileSync(outputPath + '.meta.json', JSON.stringify({ mode: 'docker-runtime-base-planetiler' }));
  const ensure = () => ensureAdminRegionsPmtiles({ mode: 'auto', inputPath, outputPath, logger: { log() {}, warn() {} } });
  assert.deepEqual(await ensure(), { status: 'rebuilt', reason: 'engine_changed' });
  assert.deepEqual(await ensure(), { status: 'up_to_date', reason: 'metadata_match' });
  const features = await readFeatures(outputPath, 'regions');
  assert.deepEqual([...new Set(features.map(f => f.z))], [0, 1, 2, 3, 4, 5, 6, 7]);
  for (const feature of features) assert.deepEqual({ ...feature.properties }, properties);
});
