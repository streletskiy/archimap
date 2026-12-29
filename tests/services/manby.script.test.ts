const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPmtilesFromGeojson } = require('../../scripts/region-sync/pmtiles-builder');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archimap-manby-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const geojsonPath = path.join(dir, 'input with spaces.ndjson');
  const outputPath = path.join(dir, 'region.pmtiles');
  fs.writeFileSync(geojsonPath, '{}\n');
  fs.writeFileSync(outputPath, 'previous archive');
  const env: Record<string, string> = { REGION_SYNC_TILE_INPUT_DIR: path.join(dir, 'scratch') };
  return { geojsonPath, outputPath, env, region: { sourceLayer: 'custom', pmtilesMinZoom: 12, pmtilesMaxZoom: 15 } };
}

test('Manby defaults to one thread, an explicit MVT schema and stable GeoJSON ids', async (t) => {
  const options = fixture(t);
  const progress = [];
  const tempPaths = [];
  for (const custom of [false, true]) {
    if (custom) Object.assign(options.env, { MANBY_BIN: 'custom-manby', MANBY_THREADS: '2', MANBY_MEMORY_BUDGET: '96M' });
    const result = await buildPmtilesFromGeojson({
      ...options,
      onShardProgress: (event) => progress.push(event.detail),
      spawnSyncRef(exe, args, spawnOptions) {
        assert.equal(exe, custom ? 'custom-manby' : 'manby');
        assert.equal(spawnOptions.shell, false);
        assert.equal(args.at(-1), options.geojsonPath);
        assert.equal(args[args.indexOf('-l') + 1], 'custom');
        assert.ok(args.includes(custom ? '--threads=2' : '--threads=1'));
        assert.ok(args.includes(custom ? '--memory-budget=96M' : '--memory-budget=192M'));
        for (const arg of [
          '--tile-format=mvt', '-Z12', '-z15', '--full-detail=13', '-b4', '-r1', '--no-feature-limit', '--no-tile-size-limit',
          '--no-tiny-polygon-reduction', '--no-line-simplification', '--include=osm_key', '--include=feature_kind',
          '--include=render_roof_shape', '--include=render_hide_base_when_parts'
        ]) assert.ok(args.includes(arg), arg);
        assert.ok(!args.some((arg) => /generate-ids|use-attribute-for-id|updatable/.test(arg)));
        const temp = args[args.indexOf('-t') + 1];
        assert.equal(path.dirname(temp), options.env.REGION_SYNC_TILE_INPUT_DIR);
        assert.equal(fs.statSync(temp).isDirectory(), true);
        tempPaths.push(temp);
        const output = args[args.indexOf('-o') + 1];
        assert.notEqual(output, options.outputPath);
        fs.writeFileSync(output, 'new archive');
        return { status: 0 };
      }
    });
    assert.equal(result.engine, 'manby');
    assert.equal(result.mode, 'single');
  }
  assert.deepEqual(progress, ['manby (single pass)', 'manby (single pass)']);
  assert.notEqual(tempPaths[0], tempPaths[1]);
  assert.deepEqual(fs.readdirSync(options.env.REGION_SYNC_TILE_INPUT_DIR), []);
  assert.equal(fs.readFileSync(options.outputPath, 'utf8'), 'new archive');
});

test('invalid engine or thread settings fail before launching a builder', async (t) => {
  const options = fixture(t);
  const spawnSyncRef = () => assert.fail('unexpected subprocess');
  await assert.rejects(buildPmtilesFromGeojson({ ...options, env: { PMTILES_ENGINE: 'auto' }, spawnSyncRef }), /PMTILES_ENGINE/);
  await assert.rejects(buildPmtilesFromGeojson({ ...options, env: { MANBY_THREADS: '0' }, spawnSyncRef }), /MANBY_THREADS/);
});

test('failed Manby builds keep the old archive, discard scratch files and never implicitly launch Java', async (t) => {
  const options = fixture(t);
  for (const [result, message] of [
    [{ status: null, error: new Error('not installed') }, /MANBY_BIN/],
    [{ status: null, signal: 'SIGKILL' }, /SIGKILL/],
    [{ status: 1 }, /exit code 1/],
    [{ status: 0 }, /non-empty/]
  ] as const) {
    await assert.rejects(buildPmtilesFromGeojson({
      ...options,
      spawnSyncRef(exe, args) {
        assert.equal(exe, 'manby');
        fs.writeFileSync(path.join(args[args.indexOf('-t') + 1], 'spill'), 'partial');
        fs.writeFileSync(args[args.indexOf('-o') + 1], result.status === 0 ? '' : 'partial');
        return result;
      }
    }), message);
    assert.equal(fs.readFileSync(options.outputPath, 'utf8'), 'previous archive');
    assert.deepEqual(fs.readdirSync(options.env.REGION_SYNC_TILE_INPUT_DIR), []);
    assert.equal(fs.readdirSync(path.dirname(options.outputPath)).length, 3);
  }
});
