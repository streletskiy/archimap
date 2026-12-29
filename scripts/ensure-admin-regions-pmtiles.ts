const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { resolvePmtilesEngine } = require('./region-sync/manby');
const { ADMIN_PMTILES_CONTRACT } = require('./build-admin-regions-pmtiles');

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_INPUT = path.join(REPO_ROOT, 'frontend', 'build', 'client', 'admin-regions.geojson');
const BUNDLED_OUTPUT = path.join(REPO_ROOT, 'frontend', 'build', 'client', 'admin-regions.pmtiles');
const DEFAULT_OUTPUT = path.join(REPO_ROOT, 'data', 'cache', 'admin-regions.pmtiles');
const DEFAULT_MODE =
  String(process.env.ADMIN_REGIONS_PMTILES_ON_START || 'auto')
    .trim()
    .toLowerCase() || 'auto';
const DEFAULT_PLANETILER_BIN = String(process.env.PLANETILER_BIN || 'planetiler').trim() || 'planetiler';
const VALID_MODES = new Set(['auto', 'always', 'never']);

function normalizeMode(mode) {
  const normalized =
    String(mode || '')
      .trim()
      .toLowerCase() || DEFAULT_MODE;
  if (!VALID_MODES.has(normalized)) {
    throw new Error(`Invalid ADMIN_REGIONS_PMTILES_ON_START mode: ${normalized}`);
  }
  return normalized;
}

function toRepoRelative(filePath) {
  return path.relative(REPO_ROOT, filePath).replace(/\\/g, '/');
}

function hashFile(filePath) {
  const digest = crypto.createHash('sha256');
  digest.update(fs.readFileSync(filePath));
  return digest.digest('hex');
}

function readMetadata(metadataPath) {
  if (!fs.existsSync(metadataPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  } catch (error) {
    return {
      invalid: true,
      error: String(error?.message || error)
    };
  }
}

function buildRebuildReason({ mode, outputExists, metadata, inputSha256, engine }) {
  if (mode === 'always') return 'forced';
  if (!outputExists) return 'missing_output';
  if (!metadata) return 'missing_metadata';
  if (metadata.invalid) return 'invalid_metadata';
  if (metadata.engine !== engine) return 'engine_changed';
  if (metadata.contract !== ADMIN_PMTILES_CONTRACT || metadata.layer !== 'regions' ||
      metadata.minZoom !== 0 || metadata.maxZoom !== 7) return 'contract_changed';
  if (
    String(metadata.inputSha256 || '')
      .trim()
      .toLowerCase() !== inputSha256.toLowerCase()
  ) {
    return 'geojson_changed';
  }
  return '';
}

function runPmtilesBuild({ inputPath, outputPath, metadataPath, engine, planetilerBin }: LooseRecord) {
  const args = [
    '--import',
    'tsx',
    'scripts/build-admin-regions-pmtiles.ts',
    ...(engine === 'planetiler' ? ['--planetiler-bin', planetilerBin] : []),
    '--input',
    inputPath,
    '--output',
    outputPath,
    '--metadata-output',
    metadataPath
  ];

  const result = spawnSync(process.execPath, args, {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    shell: false,
    env: { ...process.env, PMTILES_ENGINE: engine }
  });
  if (result.status !== 0) {
    throw new Error(`build-admin-regions-pmtiles.ts exited with code ${result.status ?? 1}`);
  }
}

function ensureParentDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

async function ensureAdminRegionsPmtiles(options: LooseRecord = {}) {
  const logger = options.logger || console;
  const mode = normalizeMode(options.mode || DEFAULT_MODE);
  const inputPath = path.resolve(REPO_ROOT, String(options.inputPath || DEFAULT_INPUT));
  const outputPath = path.resolve(REPO_ROOT, String(options.outputPath || DEFAULT_OUTPUT));
  const metadataPath = path.resolve(REPO_ROOT, String(options.metadataPath || `${outputPath}.meta.json`));
  const planetilerBin = String(options.planetilerBin || DEFAULT_PLANETILER_BIN).trim() || DEFAULT_PLANETILER_BIN;

  if (mode === 'never') {
    logger.log('[admin-regions] pmtiles startup refresh disabled');
    return { status: 'skipped', reason: 'disabled' };
  }

  if (!fs.existsSync(inputPath)) {
    logger.warn(`[admin-regions] startup refresh skipped: missing input ${toRepoRelative(inputPath)}`);
    return { status: 'skipped', reason: 'missing_input' };
  }

  const engine = resolvePmtilesEngine();
  // Both web and worker mount data; container-local build assets are only a fallback.
  if (!options.outputPath && !fs.existsSync(outputPath) && fs.existsSync(BUNDLED_OUTPUT)) {
    ensureParentDir(outputPath);
    const seedPath = `${outputPath}.seed-${process.pid}`;
    fs.copyFileSync(BUNDLED_OUTPUT, seedPath);
    fs.renameSync(seedPath, outputPath);
    if (fs.existsSync(`${BUNDLED_OUTPUT}.meta.json`)) fs.copyFileSync(`${BUNDLED_OUTPUT}.meta.json`, metadataPath);
  }
  const outputExists = fs.existsSync(outputPath);
  const inputSha256 = hashFile(inputPath);
  const metadata = readMetadata(metadataPath);
  const rebuildReason = buildRebuildReason({
    mode,
    outputExists,
    metadata,
    engine,
    inputSha256
  });

  if (!rebuildReason) {
    logger.log(`[admin-regions] pmtiles up to date: ${toRepoRelative(outputPath)}`);
    return { status: 'up_to_date', reason: 'metadata_match' };
  }

  logger.log(`[admin-regions] rebuilding pmtiles on startup (${rebuildReason}): ${toRepoRelative(outputPath)}`);

  ensureParentDir(outputPath);
  ensureParentDir(metadataPath);

  const stagedOutput = `${outputPath}.building-${process.pid}-${crypto.randomBytes(6).toString('hex')}.pmtiles`;
  const stagedMetadata = `${stagedOutput}.meta.json`;
  try {
    runPmtilesBuild({
      inputPath,
      outputPath: stagedOutput,
      metadataPath: stagedMetadata,
      engine,
      planetilerBin
    });
    const publishedMetadata = JSON.parse(fs.readFileSync(stagedMetadata, 'utf8'));
    publishedMetadata.output = toRepoRelative(outputPath);
    fs.writeFileSync(stagedMetadata, `${JSON.stringify(publishedMetadata, null, 2)}\n`, 'utf8');
    fs.renameSync(stagedOutput, outputPath);
    fs.renameSync(stagedMetadata, metadataPath);
    return { status: outputExists ? 'rebuilt' : 'created', reason: rebuildReason };
  } catch (error) {
    const message = String(error?.message || error);
    if (outputExists && fs.existsSync(outputPath)) {
      logger.warn(`[admin-regions] rebuild failed, using existing pmtiles: ${message}`);
      return { status: 'failed_kept_existing', reason: rebuildReason, error: message };
    }
    throw error;
  } finally {
    fs.rmSync(stagedOutput, { force: true });
    fs.rmSync(stagedMetadata, { force: true });
  }
}

module.exports = {
  ensureAdminRegionsPmtiles
};

if (require.main === module) {
  ensureAdminRegionsPmtiles().catch((error) => {
    console.error(`[admin-regions] startup refresh failed: ${String(error?.message || error)}`);
    process.exit(1);
  });
}
