const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { pickIntegrationPort } = require('./test-ports');
const { checkBuildingLists, checkBuildingListAccess } = require('./building-lists');
const { hasCdnReference } = require('../../scripts/cdn-references');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseSetCookie(raw) {
  const first = String(raw || '').split(';')[0];
  const [name, value] = first.split('=');
  if (!name || value == null) return null;
  return { name: name.trim(), value: value.trim() };
}

function setCookiesFromHeaders(cookieJar, headers) {
  if (typeof headers.getSetCookie === 'function') {
    for (const raw of headers.getSetCookie()) {
      const parsed = parseSetCookie(raw);
      if (parsed) cookieJar.set(parsed.name, parsed.value);
    }
    return;
  }
  const fallback = headers.get('set-cookie');
  if (!fallback) return;
  const parsed = parseSetCookie(fallback);
  if (parsed) cookieJar.set(parsed.name, parsed.value);
}

function parseAppConfigJsPayload(text) {
  const match = String(text || '').match(/window\.__ARCHIMAP_CONFIG\s*=\s*(\{[\s\S]*\});?\s*$/);
  if (!match) {
    throw new Error('Failed to parse app-config.js payload');
  }
  return JSON.parse(match[1]);
}

test('integration: auth/csrf/admin/search/system endpoints', async (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'archimap-it-'));
  const port = pickIntegrationPort('api');
  const baseUrl = `http://127.0.0.1:${port}`;
  const repoDataDir = path.join(__dirname, '..', '..', 'data');
  const generatedPmtilesPaths = [];

  const server = spawn(process.execPath, ['--import', 'tsx', 'server.sveltekit.ts'], {
    cwd: path.join(__dirname, '..', '..'),
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      METRICS_ENABLED: 'true',
      AUTO_SYNC_ENABLED: 'false',
      AUTO_SYNC_ON_START: 'false',
      AUTO_SYNC_INTERVAL_HOURS: '0',
      SESSION_ALLOW_MEMORY_FALLBACK: 'true',
      SESSION_COOKIE_SECURE: 'false',
      REDIS_URL: 'redis://127.0.0.1:6399',
      SESSION_SECRET: 'integration-test-secret',
      APP_BASE_URL: baseUrl,
      DB_PROVIDER: 'sqlite',
      OSM_DB_PATH: path.join(tempRoot, 'osm.db'),
      SMTP_URL: '',
      SMTP_HOST: '',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_USER: '',
      SMTP_PASS: '',
      EMAIL_FROM: '',
      ARCHIMAP_DB_PATH: path.join(tempRoot, 'archimap.db'),
      LOCAL_EDITS_DB_PATH: path.join(tempRoot, 'local-edits.db'),
      USER_EDITS_DB_PATH: path.join(tempRoot, 'user-edits.db'),
      USER_AUTH_DB_PATH: path.join(tempRoot, 'users.db')
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let serverOutput = '';
  server.stdout.on('data', (chunk) => {
    serverOutput += chunk.toString();
  });
  server.stderr.on('data', (chunk) => {
    serverOutput += chunk.toString();
  });

  async function waitUntilReady(timeoutMs = 30000) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      try {
        const response = await fetch(`${baseUrl}/readyz`);
        if (response.ok) return;
      } catch {
        // ignore until server is reachable
      }
      await sleep(250);
    }
    throw new Error(`Server did not become ready in ${timeoutMs}ms`);
  }

  async function createMasterAdmin({ email, password, firstName, lastName }: LooseRecord) {
    const args = ['--import', 'tsx', 'scripts/create-master-admin.ts', `--email=${email}`, `--password=${password}`];
    if (firstName) args.push(`--first-name=${firstName}`);
    if (lastName) args.push(`--last-name=${lastName}`);

    await new Promise<void>((resolve, reject) => {
      const script = spawn(process.execPath, args, {
        cwd: path.join(__dirname, '..', '..'),
        env: {
          ...process.env,
          DB_PROVIDER: 'sqlite',
          USER_AUTH_DB_PATH: path.join(tempRoot, 'users.db')
        },
        stdio: ['ignore', 'pipe', 'pipe']
      });

      let output = '';
      script.stdout.on('data', (chunk) => {
        output += chunk.toString();
      });
      script.stderr.on('data', (chunk) => {
        output += chunk.toString();
      });
      script.on('error', reject);
      script.on('exit', (code: number | null) => {
        if (code === 0) return resolve();
        return reject(new Error(`create-master-admin failed (code=${code})\n${output}`));
      });
    });
  }

  const cookieJar = new Map();
  async function callApi(pathname, options: LooseRecord = {}) {
    const headers = { ...(options.headers || {}) };
    if (cookieJar.size > 0) {
      headers.cookie = [...cookieJar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    }
    const response = await fetch(`${baseUrl}${pathname}`, {
      ...options,
      headers
    });
    setCookiesFromHeaders(cookieJar, response.headers);
    return response;
  }

  try {
    await t.test('startup + system endpoints', async () => {
      await waitUntilReady();

      const health = await callApi('/healthz');
      assert.equal(health.status, 200);
      const healthBody = await health.json();
      assert.equal(healthBody.ok, true);
      assert.equal(typeof healthBody.version?.version, 'string');
      assert.equal(typeof healthBody.version?.git?.commit, 'string');

      const version = await callApi('/api/version');
      assert.equal(version.status, 200);
      const versionBody = await version.json();
      assert.equal(typeof versionBody.version, 'string');
      assert.equal(typeof versionBody.git?.describe, 'string');
      assert.equal(typeof versionBody.git?.commit, 'string');
      assert.equal(typeof versionBody.buildTime, 'string');

      const ready = await callApi('/readyz');
      assert.equal(ready.status, 200);
      const readyBody = await ready.json();
      assert.equal(readyBody.ok, true);

      const metrics = await callApi('/metrics');
      assert.equal(metrics.status, 200);
      const metricsText = await metrics.text();
      assert.match(metricsText, /archimap_http_requests_total/);

      const mainPage = await callApi('/');
      assert.equal(mainPage.status, 200);
      const csp = String(mainPage.headers.get('content-security-policy') || '');
      assert.ok(csp.length > 0);
      assert.equal(/\bscript-src\s[^;]*unsafe-inline/.test(csp), false);
      assert.equal(/\bstyle-src\s[^;]*unsafe-inline/.test(csp), false);
      assert.equal(mainPage.headers.get('x-content-type-options'), 'nosniff');
      const html = await mainPage.text();
      assert.equal(hasCdnReference(html), false);

      const appConfig = await callApi('/app-config.js');
      assert.equal(appConfig.status, 200);
      const appConfigText = await appConfig.text();
      const appConfigPayload = parseAppConfigJsPayload(appConfigText);
      assert.equal(appConfigPayload.hasPublishedBuildingLists, false);
      assert.equal(appConfigPayload.basemap.provider, 'carto');
      assert.equal(appConfigPayload.basemap.maptilerApiKey, '');
      assert.equal(appConfigPayload.basemap.customBasemapUrl, '');
      assert.equal(appConfigPayload.basemap.customBasemapApiKey, '');
      assert.equal(appConfigPayload.mapSelection.debug, false);
    });

    await t.test('registration does not depend on bootstrap first admin', async () => {
      const registerStart = await callApi('/api/register/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'user-no-admin@example.com',
          password: '12345678',
          firstName: 'Regular',
          lastName: 'User',
          acceptTerms: true,
          acceptPrivacy: true
        })
      });

      // Registration is enabled, but SMTP is not configured in this test.
      // The key expectation: no "bootstrap admin disabled" style block (403).
      assert.equal(registerStart.status, 503);
      const registerBody = await registerStart.json();
      assert.match(String(registerBody.error || ''), /Email delivery is not configured/i);
    });

    await t.test('public style overrides endpoint is readable and admin mutation requires auth', async () => {
      const publicOverrides = await callApi('/api/style-overrides');
      assert.equal(publicOverrides.status, 200);
      const publicBody = await publicOverrides.json();
      assert.ok(Array.isArray(publicBody?.items));
      assert.equal(publicBody.items.length, 0);

      const createWithoutAuth = await callApi('/api/admin/style-overrides', {
        method: 'POST',
        headers: {
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          override: {
            region_pattern: 'ru-*',
            style_key: 'omani',
            is_allowed: true
          }
        })
      });
      assert.equal(createWithoutAuth.status, 401);
    });

    let csrfToken = '';
    const adminPassword = crypto.randomUUID();
    await t.test('create master admin via CLI + login + csrf-protected profile update', async () => {
      await createMasterAdmin({
        email: 'admin@example.com',
        password: adminPassword,
        firstName: 'Admin',
        lastName: 'User'
      });

      const login = await callApi('/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'admin@example.com',
          password: adminPassword
        })
      });
      assert.equal(login.status, 200);
      const loginBody = await login.json();
      assert.equal(loginBody.ok, true);
      csrfToken = String(loginBody.csrfToken || '');
      assert.ok(csrfToken.length > 10);

      const profileNoCsrf = await callApi('/api/account/profile', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ firstName: 'NoCsrf' })
      });
      assert.equal(profileNoCsrf.status, 403);

      const profileOk = await callApi('/api/account/profile', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({ firstName: 'Updated', lastName: 'Admin' })
      });
      assert.equal(profileOk.status, 200);
      const profileBody = await profileOk.json();
      assert.equal(profileBody.ok, true);
    });

    await t.test('admin and search endpoints', async () => {
      const users = await callApi('/api/admin/users');
      assert.equal(users.status, 200);
      const usersBody = await users.json();
      assert.ok(Array.isArray(usersBody.items));
      assert.ok(usersBody.items.some((item) => String(item.email || '') === 'admin@example.com'));

      const shortQuery = await callApi('/api/search-buildings?q=a');
      assert.equal(shortQuery.status, 400);
      const searchBody = await shortQuery.json();
      assert.match(String(searchBody.error || ''), /Minimum query length/i);

      const invalidBbox = await callApi('/api/search-buildings?q=test&west=44&south=56&east=44.1');
      assert.equal(invalidBbox.status, 400);

      const searchOk = await callApi('/api/search-buildings?q=test&limit=5');
      assert.equal(searchOk.status, 200);
      const searchOkBody = await searchOk.json();
      assert.equal(typeof searchOkBody.total, 'number');
      const searchEtag = String(searchOk.headers.get('etag') || '');
      assert.ok(searchEtag.length > 0);

      const searchNotModified = await callApi('/api/search-buildings?q=test&limit=5', {
        headers: { 'if-none-match': searchEtag }
      });
      assert.equal(searchNotModified.status, 304);

      const mapSearch = await callApi('/api/search-buildings-map?q=test&west=44&south=56&east=44.1&north=56.1');
      assert.equal(mapSearch.status, 200);
      const mapSearchBody = await mapSearch.json();
      assert.equal(typeof mapSearchBody.total, 'number');
      assert.equal(typeof mapSearchBody.truncated, 'boolean');
      assert.ok(Array.isArray(mapSearchBody.items));
    });

    await t.test('general settings expose basemap provider in admin api and runtime config', async () => {
      const generalSettings = await callApi('/api/admin/app-settings/general');
      assert.equal(generalSettings.status, 200);
      const generalSettingsBody = await generalSettings.json();
      assert.equal(generalSettingsBody?.ok, true);
      assert.equal(generalSettingsBody?.item?.general?.basemapProvider, 'carto');

      const saveGeneral = await callApi('/api/admin/app-settings/general', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({
          general: {
            ...(generalSettingsBody?.item?.general || {}),
            appDisplayName: 'archimap',
            appBaseUrl: baseUrl,
            basemapProvider: 'maptiler',
            maptilerApiKey: 'integration-maptiler-key'
          }
        })
      });
      assert.equal(saveGeneral.status, 200);
      const saveGeneralBody = await saveGeneral.json();
      assert.equal(saveGeneralBody?.ok, true);
      assert.equal(saveGeneralBody?.item?.general?.basemapProvider, 'maptiler');
      assert.equal(saveGeneralBody?.item?.general?.maptilerApiKey, 'integration-maptiler-key');

      const appConfig = await callApi('/app-config.js');
      assert.equal(appConfig.status, 200);
      const appConfigText = await appConfig.text();
      const appConfigPayload = parseAppConfigJsPayload(appConfigText);
      assert.equal(appConfigPayload.basemap.provider, 'maptiler');
      assert.equal(appConfigPayload.basemap.maptilerApiKey, 'integration-maptiler-key');
      assert.equal(appConfigPayload.basemap.customBasemapUrl, '');
      assert.equal(appConfigPayload.basemap.customBasemapApiKey, '');

      const invalidGeneral = await callApi('/api/admin/app-settings/general', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({
          general: {
            ...(saveGeneralBody?.item?.general || {}),
            basemapProvider: 'maptiler',
            maptilerApiKey: ''
          }
        })
      });
      assert.equal(invalidGeneral.status, 400);
      const invalidGeneralBody = await invalidGeneral.json();
      assert.match(String(invalidGeneralBody?.error || ''), /MapTiler API key/i);
    });

    await t.test('custom basemap settings are exposed in admin api and runtime config', async () => {
      const generalSettings = await callApi('/api/admin/app-settings/general');
      assert.equal(generalSettings.status, 200);
      const generalSettingsBody = await generalSettings.json();

      const saveCustomGeneral = await callApi('/api/admin/app-settings/general', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({
          general: {
            ...(generalSettingsBody?.item?.general || {}),
            appDisplayName: 'archimap',
            appBaseUrl: baseUrl,
            basemapProvider: 'custom',
            customBasemapUrl: 'https://tiles.example.com/current.json',
            customBasemapApiKey: 'integration-custom-key'
          }
        })
      });
      assert.equal(saveCustomGeneral.status, 200);
      const saveCustomGeneralBody = await saveCustomGeneral.json();
      assert.equal(saveCustomGeneralBody?.ok, true);
      assert.equal(saveCustomGeneralBody?.item?.general?.basemapProvider, 'custom');
      assert.equal(saveCustomGeneralBody?.item?.general?.customBasemapUrl, 'https://tiles.example.com/current.json');
      assert.equal(saveCustomGeneralBody?.item?.general?.customBasemapApiKey, 'integration-custom-key');

      const customAppConfig = await callApi('/app-config.js');
      assert.equal(customAppConfig.status, 200);
      const customAppConfigText = await customAppConfig.text();
      const customAppConfigPayload = parseAppConfigJsPayload(customAppConfigText);
      assert.equal(customAppConfigPayload.basemap.provider, 'custom');
      assert.equal(customAppConfigPayload.basemap.customBasemapUrl, 'https://tiles.example.com/current.json');
      assert.equal(customAppConfigPayload.basemap.customBasemapApiKey, 'integration-custom-key');
    });

    await t.test('style override admin endpoints work and building-info returns region_slugs', async () => {
      const createOverride = await callApi('/api/admin/style-overrides', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({
          override: {
            region_pattern: 'ru-*',
            style_key: 'omani',
            is_allowed: true
          }
        })
      });
      assert.equal(createOverride.status, 200);
      const createOverrideBody = await createOverride.json();
      assert.equal(createOverrideBody?.ok, true);
      assert.equal(createOverrideBody?.item?.region_pattern, 'ru-*');
      assert.equal(createOverrideBody?.item?.style_key, 'omani');
      assert.equal(createOverrideBody?.item?.is_allowed, true);

      const adminOverrides = await callApi('/api/admin/style-overrides');
      assert.equal(adminOverrides.status, 200);
      const adminOverridesBody = await adminOverrides.json();
      assert.equal(adminOverridesBody?.ok, true);
      assert.equal(adminOverridesBody?.items?.length, 1);

      const publicOverrides = await callApi('/api/style-overrides');
      assert.equal(publicOverrides.status, 200);
      const publicOverridesBody = await publicOverrides.json();
      assert.deepEqual(publicOverridesBody?.items, [
        {
          id: createOverrideBody.item.id,
          region_pattern: 'ru-*',
          style_key: 'omani',
          is_allowed: true
        }
      ]);

      const mainDb = new Database(path.join(tempRoot, 'archimap.db'));
      const localDb = new Database(path.join(tempRoot, 'local-edits.db'));
      const osmDb = new Database(path.join(tempRoot, 'osm.db'));
      try {
        mainDb
          .prepare(
            `
          INSERT INTO data_sync_regions (slug, name, updated_by)
          VALUES (?, ?, ?)
        `
          )
          .run('ru-moscow', 'Moscow', 'integration-test');
        const regionId = Number(
          mainDb
            .prepare(
              `
          SELECT id
          FROM data_sync_regions
          WHERE slug = ?
        `
            )
            .get('ru-moscow')?.id || 0
        );
        assert.ok(regionId > 0);

        mainDb
          .prepare(
            `
          INSERT INTO data_region_memberships (region_id, osm_type, osm_id, created_at, updated_at)
          VALUES (?, ?, ?, datetime('now'), datetime('now'))
        `
          )
          .run(regionId, 'way', 101);
        mainDb
          .prepare(
            `
          INSERT INTO data_region_memberships (region_id, osm_type, osm_id, created_at, updated_at)
          VALUES (?, ?, ?, datetime('now'), datetime('now'))
        `
          )
          .run(regionId, 'way', 102);
        mainDb
          .prepare(
            `
          INSERT INTO data_region_memberships (region_id, osm_type, osm_id, created_at, updated_at)
          VALUES (?, ?, ?, datetime('now'), datetime('now'))
        `
          )
          .run(regionId, 'way', 103);
        mainDb
          .prepare(
            `
          INSERT INTO data_region_memberships (region_id, osm_type, osm_id, created_at, updated_at)
          VALUES (?, ?, ?, datetime('now'), datetime('now'))
        `
          )
          .run(regionId, 'way', 104);

        osmDb.exec(`
          CREATE TABLE IF NOT EXISTS building_contours (
            osm_type TEXT NOT NULL,
            osm_id INTEGER NOT NULL,
            tags_json TEXT,
            geometry_json TEXT NOT NULL,
            min_lon REAL NOT NULL,
            min_lat REAL NOT NULL,
            max_lon REAL NOT NULL,
            max_lat REAL NOT NULL,
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (osm_type, osm_id)
          );
        `);

        osmDb
          .prepare(
            `
          INSERT OR REPLACE INTO building_contours (
            osm_type, osm_id, tags_json, geometry_json, min_lon, min_lat, max_lon, max_lat, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `
          )
          .run(
            'way',
            101,
            JSON.stringify({
              building: 'yes',
              name: 'Integration test building'
            }),
            JSON.stringify({
              type: 'Polygon',
              coordinates: [
                [
                  [37.6, 55.7],
                  [37.61, 55.7],
                  [37.61, 55.71],
                  [37.6, 55.71],
                  [37.6, 55.7]
                ]
              ]
            }),
            37.6,
            55.7,
            37.61,
            55.71
          );

        osmDb
          .prepare(
            `
          INSERT OR REPLACE INTO building_contours (
            osm_type, osm_id, tags_json, geometry_json, min_lon, min_lat, max_lon, max_lat, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `
          )
          .run(
            'way',
            102,
            JSON.stringify({
              'building:part': 'apartments',
              name: 'Integration test part'
            }),
            JSON.stringify({
              type: 'Polygon',
              coordinates: [
                [
                  [37.62, 55.72],
                  [37.63, 55.72],
                  [37.63, 55.73],
                  [37.62, 55.73],
                  [37.62, 55.72]
                ]
              ]
            }),
            37.62,
            55.72,
            37.63,
            55.73
          );

        osmDb
          .prepare(
            `
          INSERT OR REPLACE INTO building_contours (
            osm_type, osm_id, tags_json, geometry_json, min_lon, min_lat, max_lon, max_lat, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `
          )
          .run(
            'way',
            103,
            JSON.stringify({
              building: 'yes',
              'building:part': 'apartments',
              name: 'Integration test mixed building',
              start_date: '1924',
              construction_date: '1880',
              'roof:shape': 'flat'
            }),
            JSON.stringify({
              type: 'Polygon',
              coordinates: [
                [
                  [37.64, 55.74],
                  [37.65, 55.74],
                  [37.65, 55.75],
                  [37.64, 55.75],
                  [37.64, 55.74]
                ]
              ]
            }),
            37.64,
            55.74,
            37.65,
            55.75
          );

        osmDb
          .prepare(
            `
          INSERT OR REPLACE INTO building_contours (
            osm_type, osm_id, tags_json, geometry_json, min_lon, min_lat, max_lon, max_lat, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `
          )
          .run(
            'way',
            104,
            JSON.stringify({
              building: 'yes',
              'building:material': 'concrete',
              'building:material:concrete': 'panels',
              name: 'Integration test concrete building'
            }),
            JSON.stringify({
              type: 'Polygon',
              coordinates: [
                [
                  [37.66, 55.76],
                  [37.67, 55.76],
                  [37.67, 55.77],
                  [37.66, 55.77],
                  [37.66, 55.76]
                ]
              ]
            }),
            37.66,
            55.76,
            37.67,
            55.77
          );

        localDb
          .prepare(
            `
          INSERT INTO architectural_info (
            osm_type,
            osm_id,
            name,
            style,
            updated_by,
            updated_at
          )
          VALUES (?, ?, ?, ?, ?, datetime('now'))
        `
          )
          .run('way', 101, 'Integration test building', 'omani', 'integration-test');

        localDb
          .prepare(
            `
          INSERT INTO architectural_info (
            osm_type,
            osm_id,
            style,
            colour,
            levels,
            year_built,
            updated_by,
            updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `
          )
          .run('way', 102, 'omani', '#8f6b3d', 3, 1988, 'integration-test');

        localDb
          .prepare(
            `
          INSERT INTO architectural_info (
            osm_type,
            osm_id,
            material,
            material_concrete,
            updated_by,
            updated_at
          )
          VALUES (?, ?, ?, ?, ?, datetime('now'))
        `
          )
          .run('way', 104, 'concrete', 'panels', 'integration-test');
      } finally {
        mainDb.close();
        localDb.close();
        osmDb.close();
      }

      const buildingInfo = await callApi('/api/building-info/way/101');
      assert.equal(buildingInfo.status, 200);
      const buildingInfoBody = await buildingInfo.json();
      assert.equal(buildingInfoBody?.name, 'Integration test building');
      assert.equal(buildingInfoBody?.feature_kind, 'building');
      assert.deepEqual(buildingInfoBody?.region_slugs, ['ru-moscow']);
      assert.deepEqual(buildingInfoBody?.design_ref_suggestions, []);
      assert.equal('source_feature' in buildingInfoBody, false);

      const buildingWithSource = await callApi('/api/building-info/way/101?includeSource=true');
      const buildingFeature = await callApi('/api/building/way/101');
      assert.equal(buildingWithSource.status, 200);
      assert.equal(buildingFeature.status, 200);
      const { source_feature: sourceFeature, ...info } = await buildingWithSource.json();
      const feature = await buildingFeature.json();
      assert.deepEqual(info, buildingInfoBody);
      assert.equal(sourceFeature.id, feature.id);
      assert.deepEqual(sourceFeature.geometry, feature.geometry);
      assert.deepEqual(sourceFeature.properties.source_tags, feature.properties.source_tags);
      assert.equal(sourceFeature.properties.feature_kind, feature.properties.feature_kind);

      const partBuildingInfo = await callApi('/api/building-info/way/102');
      assert.equal(partBuildingInfo.status, 200);
      const partBuildingInfoBody = await partBuildingInfo.json();
      assert.equal(partBuildingInfoBody?.feature_kind, 'building_part');
      assert.equal(partBuildingInfoBody?.colour, '#8f6b3d');
      assert.deepEqual(partBuildingInfoBody?.region_slugs, ['ru-moscow']);

      const mixedBuildingInfo = await callApi('/api/building-info/way/103');
      assert.equal(mixedBuildingInfo.status, 200);
      const mixedBuildingInfoBody = await mixedBuildingInfo.json();
      assert.equal(mixedBuildingInfoBody?.feature_kind, 'building');
      assert.deepEqual(mixedBuildingInfoBody?.region_slugs, ['ru-moscow']);

      const concreteBuildingInfo = await callApi('/api/building-info/way/104');
      assert.equal(concreteBuildingInfo.status, 200);
      const concreteBuildingInfoBody = await concreteBuildingInfo.json();
      assert.equal(concreteBuildingInfoBody?.material, 'concrete');
      assert.equal(concreteBuildingInfoBody?.material_concrete, 'panels');
      assert.equal(concreteBuildingInfoBody?.feature_kind, 'building');
      assert.deepEqual(concreteBuildingInfoBody?.region_slugs, ['ru-moscow']);

      const concreteEdit = await callApi('/api/building-info', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({
          osmType: 'way',
          osmId: 104,
          material: 'concrete_blocks',
          design: 'typical',
          designRef: '1-447С-43',
          designYear: 1972,
          editedFields: ['material', 'design', 'design_ref', 'design_year']
        })
      });
      assert.equal(concreteEdit.status, 200);
      const concreteEditBody = await concreteEdit.json();
      assert.equal(concreteEditBody?.ok, true);

      const concreteUserEditsDb = new Database(path.join(tempRoot, 'user-edits.db'));
      try {
        const pendingConcreteEdit = concreteUserEditsDb
          .prepare(
            `
          SELECT material, material_concrete, design, design_ref, design_year
          FROM building_user_edits
          WHERE id = ?
        `
          )
          .get(concreteEditBody.editId);
        assert.equal(pendingConcreteEdit?.material, 'concrete');
        assert.equal(pendingConcreteEdit?.material_concrete, 'blocks');
        assert.equal(pendingConcreteEdit?.design, 'typical');
        assert.equal(pendingConcreteEdit?.design_ref, '1-447С-43');
        assert.equal(pendingConcreteEdit?.design_year, 1972);
      } finally {
        concreteUserEditsDb.close();
      }

      const partEdit = await callApi('/api/building-info', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({
          osmType: 'way',
          osmId: 102,
          style: 'omani',
          roofShape: 'gabled',
          colour: '#7f6a52',
          levels: '4',
          yearBuilt: '1989',
          editedFields: ['style', 'roofShape', 'colour', 'levels', 'year_built']
        })
      });
      assert.equal(partEdit.status, 200);
      const partEditBody = await partEdit.json();
      assert.equal(partEditBody?.ok, true);
      assert.equal(partEditBody?.status, 'pending');
      assert.equal(typeof partEditBody?.editId, 'number');

      const partUserEditsDb = new Database(path.join(tempRoot, 'user-edits.db'));
      try {
        const pendingPartEdit = partUserEditsDb
          .prepare(
            `
          SELECT *
          FROM building_user_edits
          WHERE id = ?
        `
          )
          .get(partEditBody.editId);
        assert.equal(pendingPartEdit?.colour, '#7f6a52');
        assert.equal(pendingPartEdit?.style, 'omani');
        assert.equal(pendingPartEdit?.roof_shape, 'gabled');
        assert.equal(pendingPartEdit?.levels, 4);
        assert.equal(pendingPartEdit?.year_built, 1989);
        assert.equal(pendingPartEdit?.name, null);
        assert.match(String(pendingPartEdit?.source_tags_json || ''), /"building:part":"apartments"/);
      } finally {
        partUserEditsDb.close();
      }

      const disallowedPartEdit = await callApi('/api/building-info', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({
          osmType: 'way',
          osmId: 102,
          name: 'Not allowed',
          style: 'omani',
          colour: '#7f6a52',
          levels: '4',
          yearBuilt: '1989',
          editedFields: ['name', 'style']
        })
      });
      assert.equal(disallowedPartEdit.status, 400);
      const disallowedPartEditBody = await disallowedPartEdit.json();
      assert.equal(disallowedPartEditBody?.code, 'ERR_BUILDING_PART_EDIT_RESTRICTED');

      const deleteOverride = await callApi(`/api/admin/style-overrides/${createOverrideBody.item.id}`, {
        method: 'DELETE',
        headers: {
          'x-csrf-token': csrfToken
        }
      });
      assert.equal(deleteOverride.status, 200);
      const deleteOverrideBody = await deleteOverride.json();
      assert.equal(deleteOverrideBody?.ok, true);

      const publicOverridesAfterDelete = await callApi('/api/style-overrides');
      assert.equal(publicOverridesAfterDelete.status, 200);
      const publicOverridesAfterDeleteBody = await publicOverridesAfterDelete.json();
      assert.deepEqual(publicOverridesAfterDeleteBody?.items, []);
    });

    await t.test('admin OSM preview keeps both dates after accepting a roof-only edit', async () => {
      const headers = { 'content-type': 'application/json', 'x-csrf-token': csrfToken };
      const edit = await callApi('/api/building-info', {
        method: 'POST',
        headers,
        body: JSON.stringify({ osmType: 'way', osmId: 103, roofShape: 'gabled', editedFields: ['roofShape'] })
      });
      assert.equal(edit.status, 200);
      const { editId } = await edit.json();
      const merge = await callApi(`/api/admin/building-edits/${editId}/merge`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ fields: ['roof_shape'] })
      });
      assert.equal(merge.status, 200);

      const preview = await callApi('/api/admin/osm-sync/candidates/way/103');
      assert.equal(preview.status, 200);
      const { item } = await preview.json();
      assert.equal(item.currentContourTags.start_date, '1924');
      assert.equal(item.currentContourTags.construction_date, '1880');
      assert.deepEqual(item.desiredTags, { ...item.currentContourTags, 'roof:shape': 'gabled' });
    });

    await t.test('admin data settings endpoints support create/rename/delete flow for regions', async () => {
        const dataSettings = await callApi('/api/admin/app-settings/data');
        assert.equal(dataSettings.status, 200);
        const dataSettingsBody = await dataSettings.json();
        assert.equal(dataSettingsBody?.ok, true);
        assert.ok(Array.isArray(dataSettingsBody?.item?.regions));

        const rejectLegacyPayload = await callApi('/api/admin/app-settings/data/regions', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-csrf-token': csrfToken
          },
          body: JSON.stringify({
            region: {
              name: 'Legacy Payload',
              slug: 'legacy-payload',
              sourceType: 'extract',
              sourceValue: 'Afghanistan',
              extractSource: 'geofabrik',
              extractId: 'afghanistan',
              extractLabel: 'Afghanistan',
              enabled: true,
              autoSyncEnabled: false,
              autoSyncOnStart: false,
              autoSyncIntervalHours: 0,
              pmtilesMinZoom: 12,
              pmtilesMaxZoom: 15,
              sourceLayer: 'buildings'
            }
          })
        });
        assert.equal(rejectLegacyPayload.status, 400);
        const rejectLegacyBody = await rejectLegacyPayload.json();
        assert.match(String(rejectLegacyBody?.error || ''), /sourceValue/i);

        const createRegion = await callApi('/api/admin/app-settings/data/regions', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-csrf-token': csrfToken
          },
          body: JSON.stringify({
            region: {
              name: 'Test Region',
              slug: 'test-region',
              sourceType: 'extract',
              extractSource: 'geofabrik',
              extractId: 'afghanistan',
              extractLabel: 'Afghanistan',
              enabled: true,
              autoSyncEnabled: false,
              autoSyncOnStart: false,
              autoSyncIntervalHours: 0,
              pmtilesMinZoom: 12,
              pmtilesMaxZoom: 15,
              sourceLayer: 'buildings'
            }
          })
        });
        assert.equal(createRegion.status, 200);
        const createRegionBody = await createRegion.json();
        assert.equal(createRegionBody?.ok, true);
        assert.equal(createRegionBody?.item?.slug, 'test-region');

        const regions = await callApi('/api/admin/app-settings/data/regions');
        assert.equal(regions.status, 200);
        const regionsBody = await regions.json();
        assert.ok(Array.isArray(regionsBody?.items));
        let region = regionsBody.items.find((item) => String(item?.slug || '') === 'test-region');
        assert.ok(region);
        assert.equal(region.lastSyncStatus, 'idle');

        const runs = await callApi(`/api/admin/app-settings/data/regions/${region.id}/runs`);
        assert.equal(runs.status, 200);
        const runsBody = await runs.json();
        assert.equal(runsBody?.ok, true);
        assert.ok(Array.isArray(runsBody?.items));
        assert.equal(runsBody.items.length, 0);

        const renameRegion = await callApi('/api/admin/app-settings/data/regions', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-csrf-token': csrfToken
          },
          body: JSON.stringify({
            region: {
              id: region.id,
              name: 'Renamed Test Region',
              slug: 'renamed-test-region',
              sourceType: 'extract',
              extractSource: 'geofabrik',
              extractId: 'afghanistan',
              extractLabel: 'Afghanistan',
              enabled: true,
              autoSyncEnabled: false,
              autoSyncOnStart: false,
              autoSyncIntervalHours: 0,
              pmtilesMinZoom: 12,
              pmtilesMaxZoom: 15,
              sourceLayer: 'buildings'
            }
          })
        });
        assert.equal(renameRegion.status, 200);
        const renameRegionBody = await renameRegion.json();
        assert.equal(renameRegionBody?.ok, true);
        assert.equal(renameRegionBody?.item?.id, region.id);
        assert.equal(renameRegionBody?.item?.slug, 'renamed-test-region');
        assert.equal(renameRegionBody?.item?.name, 'Renamed Test Region');

        const regionsAfterRename = await callApi('/api/admin/app-settings/data/regions');
        assert.equal(regionsAfterRename.status, 200);
        const regionsAfterRenameBody = await regionsAfterRename.json();
        region = regionsAfterRenameBody.items.find((item) => Number(item?.id || 0) === Number(region.id));
        assert.ok(region);
        assert.equal(region.slug, 'renamed-test-region');
        assert.equal(region.name, 'Renamed Test Region');

        const regionPmtilesPath = path.join(repoDataDir, 'regions', `buildings-region-${region.slug}.pmtiles`);
        fs.mkdirSync(path.dirname(regionPmtilesPath), { recursive: true });
        fs.writeFileSync(regionPmtilesPath, Buffer.alloc(4096, 7));
        generatedPmtilesPaths.push(regionPmtilesPath);

        const response = await callApi(`/api/data/regions/${region.id}/pmtiles`, {
          headers: {
            range: 'bytes=0-1023'
          }
        });
        assert.equal(response.status, 206);
        assert.equal(response.headers.get('accept-ranges'), 'bytes');
        assert.match(String(response.headers.get('content-range') || ''), /^bytes 0-1023\/\d+$/);
        const payload = new Uint8Array(await response.arrayBuffer());
        assert.equal(payload.length, 1024);

        const full = await callApi(`/api/data/regions/${region.id}/pmtiles`);
        assert.equal(full.status, 200);
        const pmtilesEtag = String(full.headers.get('etag') || '');
        assert.ok(pmtilesEtag.length > 0);
        assert.ok(String(full.headers.get('last-modified') || '').length > 0);
        await full.arrayBuffer();

        const notModified = await callApi(`/api/data/regions/${region.id}/pmtiles`, {
          headers: { 'if-none-match': pmtilesEtag }
        });
        assert.equal(notModified.status, 304);

        const deleteRegion = await callApi(`/api/admin/app-settings/data/regions/${region.id}`, {
          method: 'DELETE',
          headers: {
            'x-csrf-token': csrfToken
          }
        });
        const deleteRegionBody = await deleteRegion.json().catch(async () => ({ error: await deleteRegion.text() }));
        assert.equal(deleteRegion.status, 200, JSON.stringify(deleteRegionBody));
        assert.equal(deleteRegionBody?.ok, true);
        assert.equal(deleteRegionBody?.item?.region?.id, region.id, JSON.stringify(deleteRegionBody));

        const regionsAfterDelete = await callApi('/api/admin/app-settings/data/regions');
        assert.equal(regionsAfterDelete.status, 200);
        const regionsAfterDeleteBody = await regionsAfterDelete.json();
        assert.equal(
          regionsAfterDeleteBody.items.some((item) => Number(item?.id || 0) === Number(region.id)),
          false
        );
      });

    await t.test('filter preset admin/runtime endpoints support create/update/delete flow', async () => {
      const runtimeDefaults = await callApi('/api/filter-presets');
      assert.equal(runtimeDefaults.status, 200);
      const runtimeDefaultsBody = await runtimeDefaults.json();
      assert.ok(Array.isArray(runtimeDefaultsBody?.items));
      const defaultKeys = new Set(runtimeDefaultsBody.items.map((item) => String(item?.key || '').trim()));
      assert.equal(defaultKeys.has('building-levels'), true);
      assert.equal(defaultKeys.has('building-material'), true);
      const buildingLevelsDefault = runtimeDefaultsBody.items.find(
        (item) => String(item?.key || '') === 'building-levels'
      );
      assert.equal(buildingLevelsDefault?.nameI18n?.en, 'Building levels');
      assert.equal(buildingLevelsDefault?.nameI18n?.ru, 'Этажность');

      const adminList = await callApi('/api/admin/app-settings/data/filter-presets');
      assert.equal(adminList.status, 200);
      const adminListBody = await adminList.json();
      assert.equal(adminListBody?.ok, true);
      assert.ok(Array.isArray(adminListBody?.items));

      const createPreset = await callApi('/api/admin/app-settings/data/filter-presets', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({
          preset: {
            key: 'integration-preset',
            name: 'Integration preset',
            nameI18n: {
              en: 'Integration preset',
              ru: 'Интеграционный пресет'
            },
            description: 'Created in integration test',
            layers: [
              {
                id: 'layer-integration-a',
                color: '#93c5fd',
                mode: 'layer',
                rules: [
                  {
                    key: 'building:material',
                    op: 'equals',
                    value: 'brick'
                  }
                ]
              }
            ]
          }
        })
      });
      assert.equal(createPreset.status, 200);
      const createPresetBody = await createPreset.json();
      assert.equal(createPresetBody?.ok, true);
      assert.ok(Number(createPresetBody?.item?.id || 0) > 0);
      assert.equal(createPresetBody?.item?.key, 'integration-preset');

      const updatePreset = await callApi('/api/admin/app-settings/data/filter-presets', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({
          preset: {
            id: createPresetBody.item.id,
            key: 'integration-preset',
            nameI18n: {
              en: 'Integration preset updated',
              ru: 'Интеграционный пресет обновлен'
            },
            description: '',
            layers: [
              {
                id: 'layer-integration-b',
                color: '#86efac',
                mode: 'layer',
                rules: [
                  {
                    key: 'building:levels',
                    op: 'greater_or_equals',
                    value: '5'
                  }
                ]
              }
            ]
          }
        })
      });
      assert.equal(updatePreset.status, 200);
      const updatePresetBody = await updatePreset.json();
      assert.equal(updatePresetBody?.ok, true);
      assert.equal(updatePresetBody?.item?.id, createPresetBody.item.id);
      assert.equal(updatePresetBody?.item?.name, 'Integration preset updated');
      assert.equal(updatePresetBody?.item?.nameI18n?.en, 'Integration preset updated');
      assert.equal(updatePresetBody?.item?.nameI18n?.ru, 'Интеграционный пресет обновлен');
      assert.equal(updatePresetBody?.item?.layers?.length, 1);

      const runtimeWithCustom = await callApi('/api/filter-presets');
      assert.equal(runtimeWithCustom.status, 200);
      const runtimeWithCustomBody = await runtimeWithCustom.json();
      const custom = runtimeWithCustomBody?.items?.find((item) => String(item?.key || '') === 'integration-preset');
      assert.ok(custom);
      assert.equal(custom?.name, 'Integration preset updated');
      assert.equal(custom?.nameI18n?.en, 'Integration preset updated');
      assert.equal(custom?.nameI18n?.ru, 'Интеграционный пресет обновлен');

      const deletePreset = await callApi(`/api/admin/app-settings/data/filter-presets/${createPresetBody.item.id}`, {
        method: 'DELETE',
        headers: {
          'x-csrf-token': csrfToken
        }
      });
      assert.equal(deletePreset.status, 200);
      const deletePresetBody = await deletePreset.json();
      assert.equal(deletePresetBody?.ok, true);
      assert.equal(deletePresetBody?.item?.id, createPresetBody.item.id);

      const runtimeAfterDelete = await callApi('/api/filter-presets');
      assert.equal(runtimeAfterDelete.status, 200);
      const runtimeAfterDeleteBody = await runtimeAfterDelete.json();
      assert.equal(
        runtimeAfterDeleteBody?.items?.some((item) => String(item?.key || '') === 'integration-preset'),
        false
      );
    });

    await t.test('filter-matches endpoint validates input, returns meta and uses cache', async () => {
      const invalid = await callApi('/api/buildings/filter-matches', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          bbox: { west: 'x', south: 0, east: 1, north: 1 },
          rules: []
        })
      });
      assert.equal(invalid.status, 400);

      const emptyRules = await callApi('/api/buildings/filter-matches', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          bbox: { west: 44, south: 56, east: 44.02, north: 56.02 },
          zoomBucket: 14,
          rules: []
        })
      });
      assert.equal(emptyRules.status, 200);
      const emptyBody = await emptyRules.json();
      assert.deepEqual(emptyBody.matchedKeys, []);
      assert.deepEqual(emptyBody.matchedLocations, []);
      assert.equal(Boolean(emptyBody?.meta?.cacheHit), false);
      assert.equal(typeof emptyBody?.meta?.elapsedMs, 'number');
      assert.equal(typeof emptyBody?.meta?.rulesHash, 'string');
      assert.equal(typeof emptyBody?.meta?.bboxHash, 'string');

      const payload = {
        bbox: { west: 44, south: 56, east: 44.02, north: 56.02 },
        zoomBucket: 14,
        rules: [{ key: 'name', op: 'contains', value: 'test' }],
        maxResults: 15
      };

      const first = await callApi('/api/buildings/filter-matches', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      assert.equal(first.status, 200);
      const firstBody = await first.json();
      assert.ok(Array.isArray(firstBody?.matchedKeys));
      assert.ok(Array.isArray(firstBody?.matchedFeatureIds));
      assert.ok(Array.isArray(firstBody?.matchedLocations));
      assert.equal(firstBody.matchedLocations.length, firstBody.matchedFeatureIds.length);
      assert.equal(firstBody.matchedCount, firstBody.matchedFeatureIds.length);
      if (firstBody.matchedLocations.length > 0) {
        assert.equal(typeof firstBody.matchedLocations[0]?.id, 'number');
        assert.equal(typeof firstBody.matchedLocations[0]?.lon, 'number');
        assert.equal(typeof firstBody.matchedLocations[0]?.lat, 'number');
      }
      assert.equal(typeof firstBody?.meta?.truncated, 'boolean');
      assert.equal(Boolean(firstBody?.meta?.cacheHit), false);

      const markerPointLevel = await callApi('/api/buildings/filter-matches', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          bbox: { west: 37.59, south: 55.69, east: 37.68, north: 55.78 },
          zoomBucket: 5,
          renderMode: 'markers',
          rules: [{ key: 'name', op: 'contains', value: 'Integration test' }],
          maxResults: 15
        })
      });
      assert.equal(markerPointLevel.status, 200);
      const markerPointLevelBody = await markerPointLevel.json();
      assert.ok(Array.isArray(markerPointLevelBody?.matchedLocations));
      assert.equal(markerPointLevelBody.matchedLocations.length, 4);
      assert.equal(markerPointLevelBody.matchedFeatureIds.length, 4);
      assert.equal(
        markerPointLevelBody.matchedLocations.every((point) => point?.count === 1),
        true
      );
      assert.equal(markerPointLevelBody.matchedCount, 4);
      assert.equal(Boolean(markerPointLevelBody?.meta?.truncated), false);

      const second = await callApi('/api/buildings/filter-matches', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      assert.equal(second.status, 200);
      const secondBody = await second.json();
      assert.equal(Boolean(secondBody?.meta?.cacheHit), true);
      assert.equal(secondBody?.meta?.rulesHash, firstBody?.meta?.rulesHash);
      assert.equal(secondBody?.meta?.bboxHash, firstBody?.meta?.bboxHash);
    });

    await t.test('filter-matches-batch endpoint validates input, returns items and uses cache', async () => {
      const invalid = await callApi('/api/buildings/filter-matches-batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          bbox: { west: 44, south: 56, east: 44.02, north: 56.02 },
          requests: 'bad'
        })
      });
      assert.equal(invalid.status, 400);

      const payload = {
        bbox: { west: 37.59, south: 55.69, east: 37.68, north: 55.78 },
        zoomBucket: 5,
        renderMode: 'markers',
        requests: [
          {
            id: 'contains-test',
            rules: [{ key: 'name', op: 'contains', value: 'Integration test' }],
            maxResults: 15
          },
          {
            id: 'exists-name',
            rules: [{ key: 'name', op: 'exists', value: '' }],
            maxResults: 15
          }
        ]
      };

      const first = await callApi('/api/buildings/filter-matches-batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      assert.equal(first.status, 200);
      const firstBody = await first.json();
      assert.ok(Array.isArray(firstBody?.items));
      assert.equal(firstBody.items.length, 2);
      assert.equal(firstBody.items[0]?.id, 'contains-test');
      assert.ok(Array.isArray(firstBody.items[0]?.matchedKeys));
      assert.ok(Array.isArray(firstBody.items[0]?.matchedLocations));
      assert.equal(firstBody.items[0]?.matchedLocations.length, 4);
      assert.equal(
        firstBody.items[0]?.matchedLocations.every((point) => point?.count === 1),
        true
      );
      assert.equal(firstBody.items[0]?.matchedCount, 4);
      assert.equal(firstBody.items[1]?.matchedLocations.length, 4);
      assert.equal(firstBody.items[1]?.matchedCount, 4);
      assert.equal(typeof firstBody.items[0]?.meta?.truncated, 'boolean');
      assert.equal(Boolean(firstBody.items[0]?.meta?.cacheHit), false);

      const second = await callApi('/api/buildings/filter-matches-batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      assert.equal(second.status, 200);
      const secondBody = await second.json();
      assert.equal(secondBody.items.length, 2);
      assert.equal(Boolean(secondBody.items[0]?.meta?.cacheHit), true);

      const compact = await callApi('/api/buildings/filter-matches-batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'accept-encoding': 'gzip' },
        body: JSON.stringify({ ...payload, renderMode: 'contours', includeLocations: false })
      });
      assert.equal(compact.status, 200);
      assert.equal(compact.headers.get('cache-control'), 'private, no-store');
      const compactBody = await compact.json();
      assert.deepEqual(compactBody.items[0].matchedKeys, firstBody.items[0].matchedKeys);
      assert.deepEqual(compactBody.items[0].matchedLocations, []);

      const renamed = await callApi('/api/buildings/filter-matches-batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...payload, requests: payload.requests.map((item) => ({ ...item, id: `new-${item.id}` })) })
      });
      const renamedBody = await renamed.json();
      assert.equal(renamedBody.meta.cacheHit, true);
      assert.equal(renamedBody.items[0].id, 'new-contains-test');
    });

    await t.test('building lists require admin privileges and CSRF even for editors', async () => {
      await checkBuildingListAccess({ baseUrl, callApi, tempRoot, adminPassword });
    });

    await t.test('building lists preserve edition membership, private drafts and photos', async () => {
      await checkBuildingLists({ baseUrl, callApi, csrfToken, osmId: 101, tempRoot });
    });
  } finally {
    if (server.exitCode == null && server.signalCode == null) {
      const closed = new Promise((resolve) => server.once('close', resolve));
      server.kill('SIGTERM');
      await closed;
    }
    fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    for (const filePath of generatedPmtilesPaths) {
      fs.rmSync(filePath, { force: true });
    }
  }

  if (server.exitCode && server.exitCode !== 0) {
    throw new Error(`Server exited with code ${server.exitCode}\n${serverOutput}`);
  }
});
