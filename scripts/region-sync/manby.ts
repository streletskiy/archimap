const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');

function resolvePmtilesEngine(env: LooseRecord = process.env) {
  const engine = String(env.PMTILES_ENGINE || '').trim().toLowerCase() || 'manby';
  if (engine !== 'manby' && engine !== 'planetiler') {
    throw new Error('Invalid PMTILES_ENGINE. Expected manby or planetiler.');
  }
  return engine;
}

function runManbyBuild({
  inputPath,
  outputPath,
  layer,
  schemaName,
  minZoom,
  maxZoom,
  fullDetail,
  attributeKeys,
  env = process.env,
  spawnSyncRef = spawnSync
}: LooseRecord) {
  const bin = String(env.MANBY_BIN || '').trim() || 'manby';
  const threads = Number(String(env.MANBY_THREADS || '').trim() || '1');
  const budget = String(env.MANBY_MEMORY_BUDGET || '').trim() || '192M';
  if (!Number.isSafeInteger(threads) || threads < 1) throw new Error('MANBY_THREADS must be a positive integer');
  if (!Number.isInteger(minZoom) || !Number.isInteger(maxZoom) || minZoom < 0 || maxZoom < minZoom || maxZoom > 26) {
    throw new Error('Invalid Manby zoom range');
  }

  const scratch = String(env.REGION_SYNC_TILE_INPUT_DIR || '').trim() || os.tmpdir();
  const outputDir = path.dirname(path.resolve(outputPath));
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(scratch, { recursive: true });
  const staged = path.join(outputDir, `.manby-${randomUUID()}.pmtiles`);
  const tempDir = fs.mkdtempSync(path.join(path.resolve(scratch), 'archimap-manby-'));
  try {
    // The top-level GeoJSON id is stable across full and partial exports. A
    // building and its visible remainder may intentionally share that id.
    const args = [
      '--tile-format=mvt', `--name=${schemaName}`, '-l', layer, `-Z${minZoom}`, `-z${maxZoom}`, '-b4',
      ...(fullDetail ? [`--full-detail=${fullDetail}`] : []),
      ...attributeKeys.map((key) => `--include=${key}`),
      `--threads=${threads}`, `--memory-budget=${budget}`,
      '--no-feature-limit', '--no-tile-size-limit',
      '--no-tiny-polygon-reduction', '--no-line-simplification', '-r1',
      '-q', '-t', tempDir, '-o', staged, path.resolve(inputPath)
    ];
    const result = spawnSyncRef(bin, args, { stdio: 'inherit', shell: false, windowsHide: true, env });
    if (result.error) {
      throw new Error(`Cannot run Manby. Check MANBY_BIN. ${result.error.message}`, { cause: result.error });
    }
    if (result.status !== 0) {
      throw new Error(`Manby failed with ${result.signal ? 'signal ' + result.signal : 'exit code ' + result.status}`);
    }
    const stat = fs.statSync(staged, { throwIfNoEntry: false });
    if (!stat?.isFile() || !stat.size) throw new Error('Manby did not produce a non-empty PMTiles archive');
    fs.renameSync(staged, outputPath);
  } finally {
    fs.rmSync(staged, { force: true });
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

module.exports = { resolvePmtilesEngine, runManbyBuild };
