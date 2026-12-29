const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createWeakEtag,
  isResourceNotModified,
  sendCachedJson,
  sendCompressedJson,
  toHttpDate
} = require('../../src/lib/server/infra/http-cache.infra');
const { parseRangeHeader, nginxArchiveUri, sendPmtiles } = require('../../src/lib/server/infra/pmtiles-stream.infra');

test('nginx offload only accepts canonical published archives and ordinary proxy GETs', () => {
  const request: { method: string; headers: Record<string, string> } = { method: 'GET', headers: { 'x-archimap-nginx': '1' } };
  const enabled = { PMTILES_NGINX: 'true' };
  const uri = (name, req = request, env = enabled) => nginxArchiveUri(req, '/data/' + name, '/data', env);
  for (const file of ['cache/admin-regions.pmtiles', 'regions/buildings-region-city_2.pmtiles', 'regions/buildings-region-17.pmtiles']) {
    assert.equal(uri(file), '/_archimap/' + file);
    assert.equal(uri(file, request, { PMTILES_NGINX: 'false' }), null);
    assert.equal(uri(file, { method: 'HEAD', headers: request.headers }), null);
    assert.equal(uri(file, { method: 'GET', headers: {} }), null);
    for (const headers of [{ 'if-none-match': '*' }, { 'if-range': 'a' }, { range: 'bytes=1-9999999999999999999' }]) {
      assert.equal(uri(file, { ...request, headers: { ...request.headers, ...headers } }), null);
    }
  }
  for (const file of ['../frontend/build/client/admin-regions.pmtiles', 'cache/other.pmtiles',
    'regions/buildings-region-a.pmtiles.tmp', 'regions/buildings-region-a%2fb.pmtiles', 'regions/buildings-region-a?.pmtiles']) {
    assert.equal(uri(file), null);
  }
});

test('the proxy receives a validated internal redirect, while invalid ranges stay in the app', t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'archimap-accel-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const file = path.join(root, 'regions', 'buildings-region-test.pmtiles');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, 'fixture');
  const send = range => {
    const response = createJsonResponseStub();
    sendPmtiles({ method: 'GET', headers: { range, 'x-archimap-nginx': '1' } }, response, file, {
      dataDir: root, env: { PMTILES_NGINX: 'true' }
    });
    return response;
  };
  const ok = send('bytes=1-4');
  assert.equal(ok.getHeader('X-Accel-Redirect'), '/_archimap/regions/buildings-region-test.pmtiles');
  assert.equal(ok.getHeader('Content-Range'), undefined);
  assert.equal(ok.getHeader('Content-Length'), undefined);
  assert.equal(ok.statusCode, 200);
  assert.ok(ok.ended);
  const bad = send('bytes=7-');
  assert.equal(bad.statusCode, 416);
  assert.equal(bad.getHeader('Content-Range'), 'bytes */7');
  assert.equal(bad.getHeader('X-Accel-Redirect'), undefined);
});

test('administrative tiles serve atomic worker updates from shared data with a bundled fallback', (t) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const os = require('node:os');
  const { registerAppRoutes } = require('../../src/lib/server/http/app.route');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'archimap-shared-tiles-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bundled = path.join(root, 'frontend', 'build', 'client', 'admin-regions.pmtiles');
  const shared = path.join(root, 'data', 'cache', 'admin-regions.pmtiles');
  fs.mkdirSync(path.dirname(bundled), { recursive: true });
  fs.mkdirSync(path.dirname(shared), { recursive: true });
  fs.writeFileSync(bundled, 'old');
  const routes = new Map();
  registerAppRoutes({ app: { get: (route, ...handlers) => routes.set(route, handlers.at(-1)) }, rootDir: root, dataDir: path.join(root, 'data') });
  const head = (headers = {}) => {
    const response = createJsonResponseStub();
    routes.get('/admin-regions.pmtiles')({ method: 'HEAD', headers }, response);
    return response;
  };
  assert.equal(head().getHeader('Content-Length'), '3');
  fs.writeFileSync(`${shared}.new`, 'worker-archive');
  fs.renameSync(`${shared}.new`, shared);
  const updated = head();
  assert.equal(updated.getHeader('Content-Length'), '14');
  assert.equal(head({ 'if-none-match': updated.getHeader('ETag') }).statusCode, 304);
  const range = head({ range: 'bytes=1-3' });
  assert.equal(range.statusCode, 206);
  assert.equal(range.getHeader('Content-Length'), '3');
});

test('failed administrative archive rebuild keeps the last complete shared archive', async (t) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const os = require('node:os');
  const childProcess = require('node:child_process');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'archimap-atomic-tiles-'));
  const modulePath = require.resolve('../../scripts/ensure-admin-regions-pmtiles');
  const previous = require.cache[modulePath];
  t.after(() => { fs.rmSync(root, { recursive: true, force: true }); delete require.cache[modulePath]; if (previous) require.cache[modulePath] = previous; });
  const inputPath = path.join(root, 'input.geojson');
  const outputPath = path.join(root, 'archive.pmtiles');
  fs.writeFileSync(inputPath, '{"type":"FeatureCollection","features":[]}');
  fs.writeFileSync(outputPath, 'complete-archive');
  t.mock.method(childProcess, 'spawnSync', (_command, args) => {
    fs.writeFileSync(args[args.indexOf('--output') + 1], 'incomplete');
    return { status: 1 };
  });
  delete require.cache[modulePath];
  const { ensureAdminRegionsPmtiles } = require(modulePath);
  const result = await ensureAdminRegionsPmtiles({ mode: 'always', inputPath, outputPath, logger: { log() {}, warn() {} } });
  assert.equal(result.status, 'failed_kept_existing');
  assert.equal(fs.readFileSync(outputPath, 'utf8'), 'complete-archive');
  assert.deepEqual(fs.readdirSync(root).sort(), ['archive.pmtiles', 'input.geojson']);
});

function createJsonResponseStub() {
  const headers = new Map();
  return {
    statusCode: null,
    body: null,
    ended: false,
    headers,
    type(value) {
      this.setHeader('Content-Type', value);
      return this;
    },
    setHeader(name, value) {
      headers.set(String(name).toLowerCase(), String(value));
      return this;
    },
    getHeader(name) {
      return headers.get(String(name).toLowerCase());
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(body) {
      this.body = Buffer.isBuffer(body) ? body.toString('utf8') : body;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    }
  };
}

test('createWeakEtag returns deterministic weak etag', () => {
  const a = createWeakEtag(Buffer.from('{"ok":true}', 'utf8'));
  const b = createWeakEtag(Buffer.from('{"ok":true}', 'utf8'));
  const c = createWeakEtag(Buffer.from('{"ok":false}', 'utf8'));
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^W\/"/);
});

test('If-None-Match takes precedence over an unchanged modification date', () => {
  assert.equal(isResourceNotModified({ headers: { 'if-none-match': 'W/"old"', 'if-modified-since': 'Fri, 30 Oct 2026 12:00:00 GMT' } },
    { etag: 'W/"new"', lastModified: 'Fri, 30 Oct 2026 12:00:00 GMT' }), false);
});

test('large cached responses compress asynchronously and preserve their body', async () => {
  const zlib = require('node:zlib');
  const payload = { items: Array.from({ length: 20000 }, (_, i) => ({ id: i, value: `building-${i}` })) };
  const res = createJsonResponseStub(); res.send = function (body) { this.body = body; return this; };
  const pending = sendCachedJson({ method: 'GET', headers: { 'accept-encoding': 'br' } }, res, payload);
  assert.equal(res.body, null);
  await pending;
  assert.deepEqual(JSON.parse(zlib.brotliDecompressSync(res.body).toString()), payload);
});

test('sendCompressedJson negotiates encoding and preserves private POST payloads', async () => {
  const zlib = require('node:zlib');
  const payload = { matchedKeys: Array.from({ length: 500 }, (_, index) => `way/${index}`) };
  for (const [accept, encoding] of [['br, gzip', 'br'], ['br;q=0, gzip;q=0.8', 'gzip'], ['br;q=0, gzip;q=0', null]]) {
    const res = createJsonResponseStub();
    res.send = function (body) { this.body = body; return this; };
    await sendCompressedJson({ method: 'POST', headers: { 'accept-encoding': accept, 'if-none-match': '*' } }, res, payload);
    assert.equal(res.statusCode, 200);
    assert.equal(res.getHeader('content-encoding') || null, encoding);
    assert.equal(res.getHeader('cache-control'), 'private, no-store');
    assert.equal(res.getHeader('vary'), 'Accept-Encoding');
    assert.equal(res.getHeader('etag'), undefined);
    const decoded = encoding === 'br' ? zlib.brotliDecompressSync(res.body)
      : encoding === 'gzip' ? zlib.gunzipSync(res.body) : res.body;
    assert.deepEqual(JSON.parse(decoded.toString()), payload);
    if (encoding) assert.ok(res.body.length < decoded.length / 2);
  }
});

test('sendCachedJson can derive ETag from a safe payload instead of the response body', () => {
  const req = {
    headers: {},
    method: 'GET'
  };
  const first = createJsonResponseStub();
  const second = createJsonResponseStub();
  const third = createJsonResponseStub();

  sendCachedJson(req, first, { url: 'https://tiles.example.test/{z}/{x}/{y}.mvt?key=secret-one' }, {
    etagPayload: {
      url: 'https://tiles.example.test/{z}/{x}/{y}.mvt',
      settingsVersion: '2026-06-15T12:00:00Z'
    }
  });
  sendCachedJson(req, second, { url: 'https://tiles.example.test/{z}/{x}/{y}.mvt?key=secret-two' }, {
    etagPayload: {
      url: 'https://tiles.example.test/{z}/{x}/{y}.mvt',
      settingsVersion: '2026-06-15T12:00:00Z'
    }
  });
  sendCachedJson(req, third, { url: 'https://tiles.example.test/{z}/{x}/{y}.mvt?key=secret-two' }, {
    etagPayload: {
      url: 'https://tiles.example.test/{z}/{x}/{y}.mvt',
      settingsVersion: '2026-06-15T12:00:01Z'
    }
  });

  assert.equal(first.getHeader('etag'), second.getHeader('etag'));
  assert.notEqual(first.getHeader('etag'), third.getHeader('etag'));
  assert.match(first.body, /secret-one/);
  assert.match(second.body, /secret-two/);
});

test('isResourceNotModified supports If-None-Match and If-Modified-Since', () => {
  const lastModified = toHttpDate(new Date('2026-03-03T00:00:00.000Z'));
  assert.equal(
    isResourceNotModified(
      {
        headers: { 'if-none-match': 'W/"abc", W/"def"' }
      },
      { etag: 'W/"def"', lastModified }
    ),
    true
  );

  assert.equal(
    isResourceNotModified(
      {
        headers: { 'if-modified-since': 'Tue, 03 Mar 2026 00:00:00 GMT' }
      },
      { etag: null, lastModified }
    ),
    true
  );
});

test('parseRangeHeader parses valid byte ranges and rejects invalid values', () => {
  assert.deepEqual(parseRangeHeader('bytes=0-1023', 4096), { start: 0, end: 1023 });
  assert.deepEqual(parseRangeHeader('bytes=1024-', 4096), { start: 1024, end: 4095 });
  assert.deepEqual(parseRangeHeader('bytes=-256', 4096), { start: 3840, end: 4095 });
  assert.equal(parseRangeHeader('bytes=5000-6000', 4096), null);
  assert.equal(parseRangeHeader('items=0-1', 4096), null);
});
