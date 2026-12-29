const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { test, expect } = require('@playwright/test');
const { pickIntegrationPort } = require('../integration/test-ports');

const PORT = pickIntegrationPort('e2eSmoke');
const BASE_URL = `http://127.0.0.1:${PORT}`;
const BUILDING_LEVELS_FILTER_URL =
  'AgEPYnVpbGRpbmc6bGV2ZWxzBgKG76wBAAEBMQL94EcBAAEBMgL9unQCAAcBMwAIATUC-5I8AgAHATUACAE5AvhxcQIABwE5AAgCMTYCwIT8AQAHAjE2';

let server;
let tmpRoot;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitReady(url, timeoutMs = 20000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(`${url}/readyz`);
      if (response.ok) return;
    } catch {
      // ignore while booting
    }
    await sleep(250);
  }
  throw new Error('Server did not become ready for e2e');
}

async function openFilterPanel(page) {
  await page.getByTestId('filter-trigger').click();
  await expect(page.getByTestId('filter-panel')).toBeVisible({ timeout: 5000 });
}

async function closeFilterPanel(page) {
  const panel = page.getByTestId('filter-panel');
  if (await panel.isVisible().catch(() => false)) {
    await page.getByTestId('filter-trigger').click();
    await expect(panel).toBeHidden({ timeout: 5000 });
  }
}

async function selectMenuOption(page, wrapperTestId, label) {
  const wrapper = page.getByTestId(wrapperTestId);
  await wrapper.locator('[data-slot="select-trigger"]').click();
  await page.locator('[data-slot="select-item"]', { hasText: label }).last().click();
}

async function selectFilterTag(page, labels) {
  const field = page.getByTestId('filter-key-input').first();
  await field.locator('[data-slot="select-trigger"]').click();
  for (const label of Array.isArray(labels) ? labels : [labels]) {
    const option = page.locator('[data-slot="select-item"]', { hasText: label }).last();
    if (await option.count()) {
      await option.click();
      return;
    }
  }
  throw new Error(`Filter tag option not found: ${JSON.stringify(labels)}`);
}

test.beforeAll(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'archimap-e2e-'));

  server = spawn(process.execPath, ['--import', 'tsx', 'server.sveltekit.ts'], {
    cwd: path.join(__dirname, '..', '..'),
    env: {
      ...process.env,
      DB_PROVIDER: 'sqlite',
      PORT: String(PORT),
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      METRICS_ENABLED: 'false',
      AUTO_SYNC_ENABLED: 'false',
      AUTO_SYNC_ON_START: 'false',
      SESSION_ALLOW_MEMORY_FALLBACK: 'true',
      SESSION_COOKIE_SECURE: 'false',
      SESSION_SECRET: 'e2e-secret-value',
      APP_BASE_URL: BASE_URL,
      ARCHIMAP_DB_PATH: path.join(tmpRoot, 'archimap.db'),
      LOCAL_EDITS_DB_PATH: path.join(tmpRoot, 'local-edits.db'),
      USER_EDITS_DB_PATH: path.join(tmpRoot, 'user-edits.db'),
      USER_AUTH_DB_PATH: path.join(tmpRoot, 'users.db'),
      MAP_SELECTION_ATOMIC_DEBUG: 'true'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  await waitReady(BASE_URL);
});

test.afterAll(async () => {
  if (server && server.exitCode == null) {
    server.kill('SIGTERM');
    await new Promise((resolve) => server.once('exit', resolve));
  }
  if (tmpRoot) {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('opens home page and initializes map without runtime JS errors', async ({ page }) => {
  const runtimeErrors = [];
  const shouldIgnoreRuntimeError = (text) => {
    const message = String(text || '');
    return /Bad response code: 404|Wrong magic number for PMTiles archive|Failed to load resource|ERR_BLOCKED_BY_CLIENT/i.test(
      message
    );
  };
  page.on('pageerror', (error) => {
    const text = String(error?.message || error);
    if (shouldIgnoreRuntimeError(text)) return;
    runtimeErrors.push(text);
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (text === 'nr') return;
    if (shouldIgnoreRuntimeError(text)) return;
    runtimeErrors.push(text);
  });

  await page.goto(`${BASE_URL}/app`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.map-canvas')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 15000 });

  // Modal opening is optional in smoke mode and depends on fixture data.
  await page.locator('.map-canvas').click({ position: { x: 320, y: 260 } });
  const modal = page.locator('#building-modal');
  if (await modal.isVisible({ timeout: 1000 }).catch(() => false)) {
    await expect(modal).toBeVisible();
  }

  expect(runtimeErrors).toEqual([]);
});

test('opens legal info deep link on terms tab', async ({ page }) => {
  await page.goto(`${BASE_URL}/app/info?tab=legal&doc=terms`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.legal-markdown h1', { hasText: 'Пользовательское соглашение archimap' })).toBeVisible({
    timeout: 15000
  });
  await expect(page.locator('.legal-markdown')).toBeVisible({ timeout: 15000 });
});

test('language switch updates visible UI content', async ({ page }) => {
  await page.goto(`${BASE_URL}/app`, { waitUntil: 'domcontentloaded' });
  await page.locator('.menu-btn-trigger').click();
  await selectMenuOption(page, 'locale-select', 'English');
  await expect(page.getByRole('button', { name: 'Sign in / Register' })).toBeVisible({ timeout: 10000 });
});

test('auth modal accepts clicks, switches tabs, and closes with shared close button', async ({ page }) => {
  await page.goto(`${BASE_URL}/app`, { waitUntil: 'domcontentloaded' });
  await page.locator('.menu-btn-trigger').click();
  await page.locator('.menu-auth-actions [data-slot="button"]').click();

  const authModal = page.locator('.auth-modal');
  await expect(authModal).toBeVisible({ timeout: 10000 });

  await authModal.getByRole('button', { name: /Регистрация|Register/ }).click();
  const firstRegisterInput = authModal.locator('#auth-register-first-name');
  await expect(firstRegisterInput).toBeVisible({ timeout: 10000 });

  await firstRegisterInput.click();
  await firstRegisterInput.fill('Test');
  await expect(firstRegisterInput).toHaveValue('Test');

  await authModal.getByRole('button', { name: /Закрыть|Close/ }).click();
  await expect(authModal).toBeHidden({ timeout: 10000 });
});

test('closed panels defer dictionaries and unmount after closing', async ({ page }) => {
  const dictionaryRequests = [];
  page.on('request', (request) => {
    if (/\/api\/(filter-tag-keys|filter-presets)(\?|$)/.test(request.url())) dictionaryRequests.push(request.url());
  });
  await page.goto(`${BASE_URL}/app`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('filter-panel')).toHaveCount(0);
  await expect(page.locator('.auth-modal')).toHaveCount(0);
  await expect(page.locator('#building-modal')).toHaveCount(0);
  expect(dictionaryRequests).toEqual([]);
  await openFilterPanel(page);
  await expect.poll(() => dictionaryRequests.length).toBeGreaterThanOrEqual(2);
  await closeFilterPanel(page);
  await expect(page.getByTestId('filter-panel')).toHaveCount(0);
  await openFilterPanel(page);
  await expect(page.getByTestId('filter-apply-button')).toBeVisible();
});

test('failed logout keeps the account visible and allows a successful retry', async ({ page }) => {
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        csrfToken: 'test-token',
        user: { id: 7, firstName: 'Audit', email: 'audit@example.test' }
      }
    })
  );
  let attempts = 0;
  await page.route('**/api/logout', (route) => route.fulfill({ status: ++attempts === 1 ? 503 : 200, json: {} }));
  await page.goto(`${BASE_URL}/app`, { waitUntil: 'domcontentloaded' });
  await page.locator('.menu-btn-trigger').click();
  const logout = page.getByRole('button', { name: /^(Выйти|Sign out|Log out)$/ });
  await expect(logout).toBeVisible();
  await logout.click();
  await expect(page.getByRole('alert')).toContainText(/выйти|sign out/i);
  await expect(logout).toBeEnabled();
  await logout.click();
  await expect(logout).toHaveCount(0);
  await page.locator('.menu-btn-trigger').click();
  await expect(page.getByRole('button', { name: /Войти.*Регистрация|Sign in.*Register/ })).toBeVisible();
  expect(attempts).toBe(2);
});

test('admin creates an unpublished building list and keeps a cancelled draft', async ({ page }) => {
  const lists = [];
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        csrfToken: 'test-token',
        user: { id: 8, firstName: 'Curator', email: 'curator@example.test', isAdmin: true }
      }
    })
  );
  await page.route('**/api/admin/building-lists', (route) =>
    route.fulfill({ json: { categories: [], lists, entries: [] } })
  );
  await page.route('**/api/admin/building-lists/lists', (route) => {
    const revision = { id: 'list-1', version: 1 };
    lists.push({ ...revision, ...route.request().postDataJSON() });
    return route.fulfill({ status: 201, json: revision });
  });
  await page.goto(`${BASE_URL}/app?lang=en`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('collections-trigger').click();
  const panel = page.getByTestId('collections-panel');
  await panel.getByTestId('collection-new-list').click();
  await expect(panel.getByRole('heading', { name: 'New list' })).toBeVisible();
  const title = panel.getByLabel('Title', { exact: true });
  await title.fill('  Waterfront architecture  ');
  await panel.getByLabel('Edition', { exact: true }).fill('XIV');
  await panel.getByLabel('Period', { exact: true }).fill('2023–2024');
  page.once('dialog', (dialog) => dialog.dismiss());
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(title).toHaveValue('  Waterfront architecture  ');
  const submission = page.waitForRequest('**/api/admin/building-lists/lists');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  const request = await submission;
  expect(request.method()).toBe('POST');
  expect(request.headers()['x-csrf-token']).toBe('test-token');
  expect(request.postDataJSON()).toEqual({
    title: 'Waterfront architecture',
    categoryId: null,
    edition: 'XIV',
    period: '2023–2024',
    description: '',
    published: false
  });
  await expect(panel).toContainText('Waterfront architecture');
  await expect(title).toHaveCount(0);
});

test('admin adds a building and retries a failed upload without duplicating the entry', async ({ page }) => {
  const list = { id: 'list-1', title: 'Town houses', categoryId: null, version: 1, published: false };
  const entries = [];
  const root = '**/api/admin/building-lists';
  await page.route('**/api/me', route => route.fulfill({
    json: { authenticated: true, user: { id: 8, isAdmin: true }, csrfToken: 'test-token' }
  }));
  await page.route('**/api/building-info/way/71*', route => route.fulfill({
    json: { name: 'Test house', source_feature: null }
  }));
  await page.route(root, route => route.fulfill({ json: { categories: [], lists: [list], entries } }));
  await page.route(root + '/entries', route => {
    const body = route.request().postDataJSON();
    entries.push({ ...body, id: 'entry-1', version: 1, photos: [], available: true, lon: 44, lat: 56 });
    return route.fulfill({ json: { id: 'entry-1', version: 1 } });
  });
  let attempts = 0;
  await page.route(root + '/entries/entry-1/photos?*', route => {
    const req = route.request();
    const params = new URL(req.url()).searchParams;
    expect(params.get('caption')).toBe('Facade & garden');
    expect(params.get('version')).toBe('1');
    expect(req.headers()['content-type']).toBe('image/png');
    expect(req.postDataBuffer().length).toBeGreaterThan(10);
    if (++attempts === 1) return route.fulfill({ status: 500, json: {} });
    entries[0].version = 2;
    entries[0].photos.push({ id: 'p', caption: params.get('caption'), url: '/images/roof-shapes/dome.png' });
    return route.fulfill({ json: { id: 'entry-1', photoId: 'p', version: 2 } });
  });
  await page.goto(`${BASE_URL}/app?lang=en&building=way/71`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Add to list' }).click();
  const panel = page.getByTestId('collections-panel');
  await panel.getByLabel('Title in this list').fill('River House');
  await panel.locator('input[type=file]').setInputFiles('frontend/static/images/roof-shapes/dome.png');
  await panel.getByLabel('Caption and credit for photo 1').fill('Facade & garden');
  const save = panel.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await save.click();
  await expect(panel.locator('figcaption')).toHaveText('Facade & garden');
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ osmType: 'way', osmId: 71, listId: list.id, title: 'River House', rank: null });
});

async function enableListNavigation(page) {
  await page.route('**/app-config.js', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()) + '\nwindow.__ARCHIMAP_CONFIG.hasPublishedBuildingLists = true;' });
  });
}

test('empty map hides the list button for visitors and serves the catalog path', async ({ page }) => {
  await page.goto(BASE_URL + '/lists?lang=en', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('collections-panel')).toBeVisible();
  await expect(page.getByTestId('collections-trigger')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/\?/);
});

test('twenty editions stay searchable on mobile and refresh by permanent path', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  const category = { id: 'awards', version: 1, title: 'Architecture Awards', description: '' };
  const lists = Array.from({ length: 20 }, (_, i) => ({
    id: 'edition-' + (i + 1), version: 1, title: 'Biennale', categoryId: category.id, published: true,
    description: 'Season ' + (i + 1), edition: i === 13 ? 'XIV' : String(i + 1), period: String(1986 + i * 2)
  }));
  await enableListNavigation(page);
  await page.route('**/api/building-lists', (route) =>
    route.fulfill({ json: { categories: [category], lists, entries: [] } })
  );
  await page.goto(BASE_URL + '/lists/category/awards?lang=en', { waitUntil: 'domcontentloaded' });
  const panel = page.getByTestId('collections-panel');
  const trigger = panel.getByRole('button', { name: /Select edition/ });
  await expect(trigger).toContainText('20');
  await trigger.click();
  const search = panel.getByPlaceholder('Number, year or title');
  await search.fill('2030');
  await expect(panel).toContainText('No matches');
  await search.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await search.fill('14');
  await panel.getByRole('button', { name: /XIV.*2012/ }).click();
  await expect(page).toHaveURL(/\/lists\/edition-14\?/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(panel).toContainText('Season 14');
  await trigger.click();
  await search.fill('1986');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/lists\/edition-1\?/);
  await trigger.click();
  await panel.getByRole('button', { name: 'All editions', exact: true }).click();
  await expect(page).toHaveURL(/\/lists\/category\/awards\?/);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
});

test('guest browses a series, selects an edition and opens a ranked building on the map', async ({ page }) => {
  await enableListNavigation(page);
  const category = { id: 'series', version: 1, title: 'Architecture Awards', description: '' };
  const list = {
    id: 'spring',
    version: 1,
    title: 'Spring awards',
    description: '',
    categoryId: category.id,
    edition: 'XIII',
    period: '2021–2022',
    published: true
  };
  const building = {
    id: 'first',
    version: 1,
    listId: list.id,
    osmType: 'way',
    osmId: 71,
    title: 'River House',
    buildingName: '',
    description: 'Former river terminal',
    nomination: 'Restoration',
    status: 'winner',
    rank: 1,
    available: true,
    lon: 44.003,
    lat: 56.324,
    photos: [{ id: 'facade', url: '/images/roof-shapes/gabled.png', caption: 'Facade' }]
  };
  await page.route('**/api/building-lists', (route) =>
    route.fulfill({
      json: {
        categories: [category],
        lists: [list, { ...list, id: 'autumn', title: 'Autumn awards', edition: 'XIV', period: '2023–2024' }],
        entries: [building, { ...building, id: 'second', listId: 'autumn', status: 'nominee', rank: null, photos: [] }]
      }
    })
  );
  await page.goto(`${BASE_URL}/app?lang=en`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('collections-trigger').click();
  const panel = page.getByTestId('collections-panel');
  await panel.getByRole('button', { name: /Architecture Awards/ }).click();
  await expect(panel.getByTestId('collection-new-list')).toHaveCount(0);
  const pins = page.locator('.collection-markers button');
  await expect(pins).toHaveCount(1, { timeout: 15000 });
  await expect(pins).toHaveText('1');
  await selectMenuOption(page, 'collections-panel', 'Spring awards');
  await expect(page).toHaveURL(/\/app\/lists\/spring(\?|$)/);
  await pins.click();
  await expect(panel).toContainText('Former river terminal');
  await expect(panel).toContainText('Restoration');
  await expect(panel.locator('img[src*="gabled.png"]').first()).toBeVisible();
  // A shared entry link restores the selection before remote tiles arrive.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BASE_URL}/app?lang=en&list=spring&entry=first&3d=1`, { waitUntil: 'domcontentloaded' });
  await expect(panel).toContainText('Former river terminal');
  await expect(page).toHaveURL(/\/app\/lists\/spring\?.*entry=first/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(panel).toContainText('Former river terminal');
  await expect(pins).toHaveText('1');
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Edit entry' })).toHaveCount(0);
});

test('keeps map deep link params and renders map', async ({ page }) => {
  await page.goto(`${BASE_URL}/app?lat=40.7128&lng=-74.006&z=13.25`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 15000 });
  await expect(page).toHaveURL(/[?&]lat=/);
  await expect(page).toHaveURL(/[?&]lng=/);
  await expect(page).toHaveURL(/[?&]z=/);
});

test('resolves URL filter state on initial deep link load without moving the camera', async ({ page }) => {
  await page.goto(`${BASE_URL}/app?lat=56.320654&lng=44.002728&z=13.37&3d=0&f=${BUILDING_LEVELS_FILTER_URL}`, {
    waitUntil: 'domcontentloaded'
  });
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 15000 });
  await expect
    .poll(async () => page.locator('.map-canvas').getAttribute('data-filter-phase'), {
      timeout: 15000
    })
    .toBe('authoritative');
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const debug = globalThis.window.__MAP_DEBUG__ || {};
          const stats = debug.filterRequests || {};
          return Number(stats.finish || 0);
        }),
      { timeout: 15000 }
    )
    .toBeGreaterThan(0);
});

test('resolves URL filter state on initial deep link load at marker zoom without moving the camera', async ({
  page
}) => {
  await page.goto(`${BASE_URL}/app?lat=56.320654&lng=44.002728&z=12.5&3d=0&f=${BUILDING_LEVELS_FILTER_URL}`, {
    waitUntil: 'domcontentloaded'
  });
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 15000 });
  await expect
    .poll(async () => page.locator('.map-canvas').getAttribute('data-filter-phase'), {
      timeout: 15000
    })
    .toBe('authoritative');
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const debug = globalThis.window.__MAP_DEBUG__ || {};
          const stats = debug.filterRequests || {};
          return Number(stats.finish || 0);
        }),
      { timeout: 15000 }
    )
    .toBeGreaterThan(0);
});

test('map attribution includes archimap', async ({ page }) => {
  await page.goto(`${BASE_URL}/app`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('archimap');
});

test('building filter uses highlight layers and does not apply setFilter to base building layers', async ({ page }) => {
  await page.goto(`${BASE_URL}/app?building=way/1`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.map-canvas')).toBeVisible({ timeout: 15000 });
  await expect
    .poll(async () => page.evaluate(() => globalThis.document.body.dataset.selectedBuildingId || ''))
    .toBe('way/1');

  await openFilterPanel(page);

  await selectFilterTag(page, 'name - ');
  await page.getByTestId('filter-value-input').first().fill('test');
  await page.getByTestId('filter-apply-button').click();

  await expect
    .poll(async () =>
      page.evaluate(
        () => globalThis.document.querySelector('.map-canvas')?.getAttribute('data-filter-highlight-mode') || ''
      )
    )
    .toBe('paint-property');
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const debug = globalThis.window.__MAP_DEBUG__ || {};
          const stats = debug.filterRequests || {};
          return Number(stats.finish || 0);
        }),
      { timeout: 10000 }
    )
    .toBeGreaterThan(0);
  await expect
    .poll(
      async () =>
        page.evaluate(() => globalThis.document.querySelector('.map-canvas')?.getAttribute('data-filter-phase') || ''),
      { timeout: 10000 }
    )
    .toBe('authoritative');
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const debug = globalThis.window.__MAP_DEBUG__ || {};
          const history = Array.isArray(debug.filterPhaseHistory) ? debug.filterPhaseHistory : [];
          return history.includes('optimistic') && history.includes('authoritative');
        }),
      { timeout: 10000 }
    )
    .toBe(true);
  await expect
    .poll(async () => page.evaluate(() => globalThis.document.body.dataset.selectedBuildingId || ''))
    .toBe('way/1');

  const setFilterLayers = await page.evaluate(() => {
    const debug = globalThis.window.__MAP_DEBUG__ || {};
    return Array.isArray(debug.setFilterLayers) ? debug.setFilterLayers : [];
  });
  expect(setFilterLayers).not.toContain('local-buildings-fill');
  expect(setFilterLayers).not.toContain('local-buildings-line');
});

test('building filter handles fast rule updates and reaches authoritative state', async ({ page }) => {
  await page.goto(`${BASE_URL}/app`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.map-canvas')).toBeVisible({ timeout: 15000 });
  await openFilterPanel(page);

  const valueInput = page.getByTestId('filter-value-input').first();
  const applyBtn = page.getByTestId('filter-apply-button');

  await selectFilterTag(page, 'name - ');
  await valueInput.fill('first');
  await applyBtn.click();
  await page.waitForTimeout(140);
  await valueInput.fill('second');
  await applyBtn.click();

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const stats = (globalThis.window.__MAP_DEBUG__ || {}).filterRequests || {};
        return Number(stats.start || 0);
      })
    )
    .toBeGreaterThan(0);
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const stats = (globalThis.window.__MAP_DEBUG__ || {}).filterRequests || {};
        return Number(stats.finish || 0);
      })
    )
    .toBeGreaterThan(0);
  await expect
    .poll(async () =>
      page.evaluate(() => globalThis.document.querySelector('.map-canvas')?.getAttribute('data-filter-phase') || '')
    )
    .toBe('authoritative');
});

test('pan/zoom updates filter without request spam', async ({ page }) => {
  await page.goto(`${BASE_URL}/app`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.map-canvas')).toBeVisible({ timeout: 15000 });
  await openFilterPanel(page);
  await selectFilterTag(page, 'name - ');
  await page.getByTestId('filter-value-input').first().fill('a');
  await page.getByTestId('filter-apply-button').click();
  await expect
    .poll(async () =>
      page.evaluate(() => globalThis.document.querySelector('.map-canvas')?.getAttribute('data-filter-phase') || '')
    )
    .toBe('authoritative');
  await closeFilterPanel(page);

  const baseline = await page.evaluate(() => {
    const debug = globalThis.window.__MAP_DEBUG__ || {};
    const req = debug.filterRequests || {};
    const telemetry = debug.filterTelemetry || {};
    return {
      start: Number(req.start || 0),
      cleared: Number((telemetry.counters || {}).filter_state_cleared || 0)
    };
  });

  const canvas = page.locator('.maplibregl-canvas');
  await canvas.hover({ position: { x: 420, y: 320 } });
  await page.mouse.down();
  await page.mouse.move(280, 320, { steps: 8 });
  await page.mouse.move(520, 310, { steps: 8 });
  await page.mouse.move(360, 300, { steps: 8 });
  await page.mouse.up();

  await page.mouse.wheel(0, -1200);
  await page.mouse.wheel(0, 1200);
  await page.keyboard.press('=');
  await page.keyboard.press('-');

  await expect
    .poll(async () =>
      page.evaluate(() => globalThis.document.querySelector('.map-canvas')?.getAttribute('data-filter-phase') || '')
    )
    .not.toBe('idle');
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const debug = globalThis.window.__MAP_DEBUG__ || {};
        const stats = debug.filterRequests || {};
        return Number(stats.start || 0);
      })
    )
    .toBeLessThan(14);

  await expect
    .poll(async () =>
      page.evaluate((snapshot) => {
        const debug = globalThis.window.__MAP_DEBUG__ || {};
        const req = debug.filterRequests || {};
        return Number(req.start || 0) - Number(snapshot.start || 0);
      }, baseline)
    )
    .toBeLessThan(7);

  await expect
    .poll(async () =>
      page.evaluate((snapshot) => {
        const debug = globalThis.window.__MAP_DEBUG__ || {};
        const telemetry = debug.filterTelemetry || {};
        return Number((telemetry.counters || {}).filter_state_cleared || 0) - Number(snapshot.cleared || 0);
      }, baseline)
    )
    .toBeLessThan(1);

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const debug = globalThis.window.__MAP_DEBUG__ || {};
        const events = Array.isArray((debug.filterTelemetry || {}).recentEvents)
          ? debug.filterTelemetry.recentEvents
          : [];
        const delays = events
          .filter((item) => item?.event === 'apply_plan_finish' && Number.isFinite(Number(item?.delayFromMoveEndMs)))
          .map((item) => Number(item.delayFromMoveEndMs))
          .sort((a, b) => a - b);
        if (delays.length === 0) return 0;
        const idx = Math.min(delays.length - 1, Math.floor(delays.length * 0.95));
        return delays[idx];
      })
    )
    .toBeLessThan(2200);
});
