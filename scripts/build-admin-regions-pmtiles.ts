const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { resolvePmtilesEngine, runManbyBuild } = require('./region-sync/manby');
const {
  detectPlanetilerExecutable,
  runPlanetilerBuild,
  writePlanetilerSchema
} = require('./region-sync/planetiler');

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_INPUT = path.join(REPO_ROOT, 'frontend', 'static', 'admin-regions.geojson');
const DEFAULT_OUTPUT = path.join(REPO_ROOT, 'frontend', 'static', 'admin-regions.pmtiles');
const DEFAULT_METADATA_OUTPUT = `${DEFAULT_OUTPUT}.meta.json`;
const DEFAULT_LAYER = 'regions';
// Match the bundled public map layer. Download and update URLs belong only
// to the region catalog and must not be repeated in every tile.
const ADMIN_REGION_ATTRIBUTE_KEYS = Object.freeze([
  'ExtractId', 'ExtractSource', 'GeometrySource', 'Id', 'Iso2', 'Iso3166_2', 'Name', 'RegionKind', 'Slug'
]);
const ADMIN_PMTILES_CONTRACT = 1;
const DEFAULT_PLANETILER_BIN = String(process.env.PLANETILER_BIN || 'planetiler').trim() || 'planetiler';
const DEFAULT_PLANETILER_CONTAINER =
  String(process.env.PLANETILER_CONTAINER || 'archimap-planetiler').trim() || 'archimap-planetiler';

function parseArgs(argv = process.argv.slice(2)): LooseRecord {
  const options = {
    input: DEFAULT_INPUT,
    output: DEFAULT_OUTPUT,
    layer: DEFAULT_LAYER,
    minZoom: 0,
    maxZoom: 7,
    local: false,
    planetilerBin: DEFAULT_PLANETILER_BIN,
    planetilerContainer: DEFAULT_PLANETILER_CONTAINER,
    metadataOutput: DEFAULT_METADATA_OUTPUT
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = String(argv[index] || '').trim();
    if (!arg) continue;
    if (arg === '--input') {
      options.input = path.resolve(REPO_ROOT, String(argv[index + 1] || '').trim());
      index += 1;
      continue;
    }
    if (arg === '--output') {
      options.output = path.resolve(REPO_ROOT, String(argv[index + 1] || '').trim());
      index += 1;
      continue;
    }
    if (arg === '--metadata-output') {
      options.metadataOutput = path.resolve(REPO_ROOT, String(argv[index + 1] || '').trim());
      index += 1;
      continue;
    }
    if (arg === '--layer') {
      options.layer = String(argv[index + 1] || '').trim() || DEFAULT_LAYER;
      index += 1;
      continue;
    }
    if (arg === '--min-zoom') {
      options.minZoom = Number(argv[index + 1] || 0);
      index += 1;
      continue;
    }
    if (arg === '--max-zoom') {
      options.maxZoom = Number(argv[index + 1] || 0);
      index += 1;
      continue;
    }
    if (arg === '--local') {
      options.local = true;
      continue;
    }
    if (arg === '--planetiler-bin') {
      options.planetilerBin = String(argv[index + 1] || '').trim() || DEFAULT_PLANETILER_BIN;
      index += 1;
      continue;
    }
    if (arg === '--planetiler-container') {
      options.planetilerContainer = String(argv[index + 1] || '').trim() || DEFAULT_PLANETILER_CONTAINER;
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!Number.isInteger(options.minZoom) || options.minZoom < 0) {
    throw new Error(`Invalid --min-zoom: ${options.minZoom}`);
  }
  if (!Number.isInteger(options.maxZoom) || options.maxZoom < options.minZoom) {
    throw new Error(`Invalid --max-zoom: ${options.maxZoom}`);
  }

  return options;
}

function run(command, args, options: LooseRecord = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd || REPO_ROOT,
    stdio: options.stdio || 'inherit',
    shell: false,
    env: options.env || process.env
  });
  if (result.status !== 0) {
    throw new Error(`${command} exited with code ${result.status ?? 1}`);
  }
}

function ensureInputExists(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Input file not found: ${filePath}`);
  }
}

function ensureParentDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function toRepoRelative(filePath) {
  return path.relative(REPO_ROOT, filePath).replace(/\\/g, '/');
}

function hashFile(filePath) {
  const digest = crypto.createHash('sha256');
  digest.update(fs.readFileSync(filePath));
  return digest.digest('hex');
}

function cleanupJournal(output) {
  const journalPath = `${output}-journal`;
  if (!fs.existsSync(journalPath)) return;
  fs.rmSync(journalPath, { force: true });
}

function canRunLocalPlanetiler(planetilerBin) {
  const result = spawnSync(planetilerBin, ['--version'], {
    cwd: REPO_ROOT,
    stdio: 'ignore',
    shell: false,
    env: process.env
  });
  return result.status === 0;
}

function canRunPlanetilerContainer(container) {
  const result = spawnSync('docker', ['exec', container, 'java', '-version'], {
    stdio: 'ignore',
    shell: false
  });
  return result.status === 0;
}

function buildPmtilesLocal({
  input,
  output,
  layer,
  minZoom,
  maxZoom,
  planetilerBin
}: LooseRecord) {
  const schemaPath = `${output}.planetiler.yml`;
  try {
    runPlanetilerBuild({
      planetilerExe: planetilerBin,
      inputPath: input,
      outputPath: output,
      schemaPath,
      schemaName: 'ArchiMap Admin Regions',
      layer,
      minZoom,
      maxZoom,
      attributeKeys: ADMIN_REGION_ATTRIBUTE_KEYS,
      includeFeatureId: false,
      env: process.env
    });
  } finally {
    fs.rmSync(schemaPath, { force: true });
  }
}

function buildPmtilesContainer({
  planetilerContainer,
  input,
  output,
  layer,
  minZoom,
  maxZoom
}: LooseRecord) {
  const workspace = `/tmp/archimap-admin-${crypto.randomBytes(12).toString('hex')}`;
  const schemaHostPath = `${output}.planetiler.yml`;
  writePlanetilerSchema(schemaHostPath, {
    schemaName: 'ArchiMap Admin Regions',
    inputPath: `${workspace}/input.geojson`,
    layer,
    attributeKeys: ADMIN_REGION_ATTRIBUTE_KEYS,
    includeFeatureId: false
  });

  try {
    run('docker', ['exec', planetilerContainer, 'mkdir', '-p', workspace]);
    run('docker', ['cp', input, `${planetilerContainer}:${workspace}/input.geojson`]);
    run('docker', ['cp', schemaHostPath, `${planetilerContainer}:${workspace}/schema.yml`]);
    run('docker', [
      'exec',
      planetilerContainer,
      'java',
      '-cp', '/app/resources:/app/classes:/app/libs/*',
      'com.onthegomap.planetiler.Main',
      `${workspace}/schema.yml`,
      `--output=${workspace}/output.pmtiles`,
      '--force',
      `--minzoom=${String(minZoom)}`,
      `--maxzoom=${String(maxZoom)}`
    ]);
    run('docker', ['cp', `${planetilerContainer}:${workspace}/output.pmtiles`, output]);
  } finally {
    fs.rmSync(schemaHostPath, { force: true });
    // The random workspace belongs only to this invocation; never remove a shared path.
    spawnSync('docker', ['exec', planetilerContainer, 'rm', '-rf', workspace], { stdio: 'ignore', shell: false });
  }
}

function writeMetadata({ input, output, metadataOutput, ...build }) {
  const payload = {
    input: toRepoRelative(input),
    output: toRepoRelative(output),
    inputBytes: Number(fs.statSync(input).size || 0),
    inputSha256: hashFile(input),
    outputBytes: Number(fs.statSync(output).size || 0),
    ...build,
    generatedAt: new Date().toISOString()
  };
  ensureParentDir(metadataOutput);
  fs.writeFileSync(metadataOutput, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

function main() {
  const options = parseArgs();
  const engine = resolvePmtilesEngine();
  ensureInputExists(options.input);
  ensureParentDir(options.output);
  ensureParentDir(options.metadataOutput);

  const useLocalBuild = engine === 'manby' || options.local ||
    canRunLocalPlanetiler(options.planetilerBin || detectPlanetilerExecutable(process.env) || DEFAULT_PLANETILER_BIN);

  if (engine === 'manby') {
    runManbyBuild({
      inputPath: options.input,
      outputPath: options.output,
      schemaName: 'ArchiMap Admin Regions',
      layer: options.layer,
      minZoom: options.minZoom,
      maxZoom: options.maxZoom,
      attributeKeys: ADMIN_REGION_ATTRIBUTE_KEYS
    });
  } else if (useLocalBuild) {
    buildPmtilesLocal(options);
  } else {
    const container = options.planetilerContainer || DEFAULT_PLANETILER_CONTAINER;
    if (!canRunPlanetilerContainer(container)) {
      throw new Error(
        `Cannot run planetiler: no native binary and container "${container}" is not available. ` +
          'Install planetiler, set PLANETILER_BIN, or ensure the planetiler sidecar container is running.'
      );
    }
    buildPmtilesContainer(options);
  }

  cleanupJournal(options.output);

  const build = {
    engine,
    contract: ADMIN_PMTILES_CONTRACT,
    layer: options.layer,
    minZoom: options.minZoom,
    maxZoom: options.maxZoom,
    planetilerBin: engine === 'planetiler' && useLocalBuild ? options.planetilerBin : null,
    planetilerContainer: useLocalBuild ? null : options.planetilerContainer,
    mode: `${useLocalBuild ? 'local' : 'container'}-${engine}`
  };
  writeMetadata({
    input: options.input,
    output: options.output,
    metadataOutput: options.metadataOutput,
    ...build
  });

  const sizeBytes = Number(fs.statSync(options.output).size || 0);
  console.log(
    JSON.stringify({
      output: toRepoRelative(options.output),
      metadataOutput: toRepoRelative(options.metadataOutput),
      sizeBytes,
      ...build
    })
  );
}

module.exports = { ADMIN_PMTILES_CONTRACT };

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(String(error?.message || error));
    process.exit(1);
  }
}
