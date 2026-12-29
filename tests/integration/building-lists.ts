import type { BuildingList, BuildingListCatalog } from '../../src/lib/shared/types/building-lists';

const assert = require('node:assert/strict');
const path = require('node:path');
const Database = require('better-sqlite3');
const sharp = require('sharp');

const catalogPath = '/api/building-lists';
const adminPath = '/api/admin/building-lists';

export async function checkBuildingListAccess({ baseUrl, callApi, tempRoot, adminPassword }) {
  const writePath = adminPath + '/categories';
  const create = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Forbidden' })
  };
  assert.equal((await fetch(baseUrl + adminPath)).status, 401);
  assert.equal((await fetch(baseUrl + writePath, create)).status, 401);
  assert.equal((await callApi(writePath, create)).status, 403);

  // The editor can submit building edits, but must have no access to the private catalog or writes.
  const email = 'list-editor@example.com';
  const users = new Database(path.join(tempRoot, 'users.db'));
  try {
    users
      .prepare(
        'INSERT INTO users (email, password_hash, can_edit) SELECT ?, password_hash, 1 FROM users WHERE email = ?'
      )
      .run(email, 'admin@example.com');
  } finally {
    users.close();
  }
  const login = await fetch(baseUrl + '/api/login', {
    ...create,
    body: JSON.stringify({ email, password: adminPassword })
  });
  assert.equal(login.status, 200);
  const { csrfToken } = await login.json();
  const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
  const headers = { ...create.headers, cookie, 'x-csrf-token': csrfToken };
  assert.equal((await fetch(baseUrl + catalogPath, { headers })).status, 200);
  assert.equal((await fetch(baseUrl + adminPath, { headers })).status, 403);
  assert.equal((await fetch(baseUrl + writePath, { ...create, headers })).status, 403);
}

type ListTestOptions = {
  baseUrl: string;
  callApi: (pathname: string, options?: LooseRecord) => Promise<Response>;
  csrfToken: string;
  osmId: number;
  tempRoot?: string;
};

export async function checkBuildingLists({ baseUrl, callApi, csrfToken, osmId, tempRoot }: ListTestOptions) {
  async function checkAvailability(expected: boolean) {
    const config = await fetch(baseUrl + '/app-config.js');
    assert.equal(config.status, 200);
    const flag = (await config.text()).match(/"hasPublishedBuildingLists":\s*(true|false)/);
    assert.equal(flag?.[1], String(expected));
  }

  async function catalog(admin = false): Promise<BuildingListCatalog> {
    const response = admin ? await callApi(adminPath) : await fetch(baseUrl + catalogPath);
    assert.equal(response.status, 200);
    return response.json();
  }

  function deletePath(item: BuildingList) {
    assert.match(item.contentRevision, /^[a-f0-9]{64}$/);
    return `/lists/${item.id}?version=${item.version}&contentRevision=${item.contentRevision}`;
  }

  async function currentList(id: string) {
    return (await catalog(true)).lists.find((item) => item.id === id);
  }

  async function write(method: string, route: string, body?: unknown, status = 200, code?: string) {
    const binary = Buffer.isBuffer(body);
    const response = await callApi(adminPath + route, {
      method,
      headers: { 'x-csrf-token': csrfToken, 'content-type': binary ? 'image/png' : 'application/json' },
      body: binary ? body : JSON.stringify(body)
    });
    const data = await response.json();
    assert.equal(response.status, status, method + ' ' + route + ' returned ' + data.code);
    if (code) assert.equal(data.code, code);
    return data;
  }

  const title = 'Рейтинг ' + crypto.randomUUID();
  await write('POST', '/categories', { title: ' ' }, 400, 'ERR_LIST_INVALID');
  const category = await write('POST', '/categories', { title, description: 'Архитектура' });
  assert.equal(category.version, 1);
  const categoryPath = '/categories/' + category.id;
  const list = { title: 'Архитектурный рейтинг', categoryId: category.id, edition: 'XII', period: '2021–2022' };
  try {
    const draft = await write('POST', '/lists', list);
    const next = await write('POST', '/lists', { ...list, edition: 'XIII', period: '2023–2024' });
    const draftPath = '/lists/' + draft.id;
    const emptyDraft = await currentList(draft.id);
    await write('DELETE', draftPath + '?version=1', undefined, 400, 'ERR_LIST_INVALID');
    await write('POST', '/categories', { title: ' ' + title.toUpperCase() }, 409, 'ERR_LIST_DUPLICATE');
    await write('POST', '/lists', list, 409, 'ERR_LIST_DUPLICATE');
    await write('DELETE', categoryPath + '?version=1', undefined, 409, 'ERR_LIST_NONEMPTY');

    const building = { listId: draft.id, osmType: 'way', osmId };
    const winner = { ...building, rank: 1, status: 'winner', nomination: 'Жильё', description: 'Решение жюри' };
    await write('POST', '/entries', { ...building, osmId: 99999999999999 }, 404, 'ERR_LIST_BUILDING_NOT_FOUND');
    for (const invalid of [{ rank: 0 }, { rank: 1.5 }, { rank: 10000 }, { status: 'other' }, { osmType: 'node' }]) {
      await write('POST', '/entries', { ...building, ...invalid }, 400, 'ERR_LIST_INVALID');
    }
    const first = await write('POST', '/entries', winner);
    const firstPath = '/entries/' + first.id;
    await write('DELETE', deletePath(emptyDraft), undefined, 409, 'ERR_LIST_STALE');
    const beforePhoto = await currentList(draft.id);
    await write('POST', '/entries', building, 409, 'ERR_LIST_DUPLICATE');
    const second = await write('POST', '/entries', { ...building, listId: next.id, status: 'nominee' });
    const secondPath = '/entries/' + second.id;
    await write('PUT', secondPath, { version: second.version, listId: draft.id }, 400, 'ERR_LIST_INVALID');
    const updated = await write('PUT', secondPath, { version: second.version, status: 'nominee', title: 'Финалист' });
    await write('PUT', secondPath, { version: second.version, title: 'Old' }, 409, 'ERR_LIST_STALE');
    await write('DELETE', secondPath + '?version=' + second.version, undefined, 409, 'ERR_LIST_STALE');

    const caption = 'Фасад / юг & запад';
    const photoPath = firstPath + '/photos';
    const upload = photoPath + '?version=1&caption=' + encodeURIComponent(caption);
    await write('POST', upload, Buffer.from('<svg></svg>'), 415, 'ERR_LIST_PHOTO_FORMAT');
    await write('POST', upload, Buffer.from('89504e470d0a1a0a', 'hex'), 415, 'ERR_LIST_PHOTO_FORMAT');
    const png = await sharp({ create: { width: 2800, height: 1400, channels: 3, background: '#32856e' } })
      .withExif({ IFD0: { Artist: 'test-private-metadata' } })
      .png()
      .toBuffer();
    const photo = await write('POST', upload, png);
    assert.equal(photo.version, 2);
    assert.equal(photo.id, first.id);
    await write('DELETE', deletePath(beforePhoto), undefined, 409, 'ERR_LIST_STALE');
    await write('POST', upload, png, 409, 'ERR_LIST_STALE');
    await write(
      'DELETE',
      secondPath + '/photos/' + photo.photoId + '?version=' + updated.version,
      undefined,
      404,
      'ERR_LIST_NOT_FOUND'
    );
    const photoUrl = '/photos/' + photo.photoId;
    const hidden = await catalog();
    await checkAvailability(hidden.lists.length > 0);
    assert.equal(
      hidden.categories.some((item) => item.id === category.id),
      false
    );
    assert.equal(
      hidden.lists.some((item) => item.categoryId === category.id),
      false
    );
    assert.equal(
      hidden.entries.some((item) => item.id === first.id || item.id === second.id),
      false
    );
    assert.equal((await fetch(baseUrl + catalogPath + photoUrl)).status, 404);
    assert.equal((await fetch(baseUrl + adminPath + photoUrl)).status, 401);
    const privateCatalog = await catalog(true);
    const privateEntry = privateCatalog.entries.find((item) => item.id === first.id);
    assert.equal(privateCatalog.entries.find((item) => item.id === second.id).title, 'Финалист');
    assert.equal(privateEntry.photos[0].caption, caption);
    assert.equal((await callApi(privateEntry.photos[0].url)).status, 200);

    const published = await write('PUT', draftPath, { published: true, version: draft.version });
    const visible = await catalog();
    assert.equal('contentRevision' in visible.lists.find((item) => item.id === draft.id), false);
    await checkAvailability(true);
    assert.deepEqual(
      visible.lists.filter((item) => item.categoryId === category.id).map((item) => item.id),
      [draft.id]
    );
    assert.equal(
      visible.entries.some((item) => item.id === second.id),
      false
    );
    const entry = visible.entries.find((item) => item.id === first.id);
    assert.equal(entry.available, true);
    assert.equal(entry.buildingName, 'Integration test building');
    assert.ok(entry.lon > 37.6 && entry.lon < 37.61 && entry.lat > 55.7 && entry.lat < 55.71);
    assert.equal(entry.rank, 1);
    assert.equal(entry.nomination, winner.nomination);
    assert.equal(entry.description, winner.description);
    assert.equal(entry.photos[0].url, catalogPath + photoUrl);
    for (const [suffix, width] of [
      ['', 2560],
      ['?size=thumb', 480]
    ]) {
      const response = await fetch(baseUrl + entry.photos[0].url + suffix);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/webp');
      const metadata = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
      assert.equal(metadata.format, 'webp');
      assert.equal(metadata.width, width);
      assert.equal(metadata.height, Number(width) / 2);
      assert.equal(metadata.exif, undefined);
    }

    const editPhoto = photoPath + '/' + photo.photoId;
    const edited = await write('PUT', editPhoto, { version: photo.version, caption: 'Западный фасад' });
    const revised = (await catalog()).entries.find((item) => item.id === first.id);
    assert.equal(revised.photos[0].caption, 'Западный фасад');
    await write('DELETE', editPhoto + '?version=' + photo.version, undefined, 409, 'ERR_LIST_STALE');
    const removed = await write('DELETE', editPhoto + '?version=' + edited.version);
    assert.equal((await fetch(baseUrl + catalogPath + photoUrl)).status, 404);
    const original = await write('POST', photoPath + '?version=' + removed.version, png);
    const small = await sharp(png).resize(8).png().toBuffer();
    const replaceUrl = photoPath + '?version=' + original.version + '&replaceId=' + original.photoId;
    await write('POST', photoPath + '?version=' + original.version + '&replaceId=', small, 400, 'ERR_LIST_INVALID');
    await write('POST', replaceUrl, Buffer.from('broken'), 415, 'ERR_LIST_PHOTO_FORMAT');
    await write(
      'POST',
      secondPath + '/photos?version=' + updated.version + '&replaceId=' + original.photoId,
      small,
      404,
      'ERR_LIST_NOT_FOUND'
    );
    const originalUrl = baseUrl + catalogPath + '/photos/' + original.photoId;
    assert.equal((await fetch(originalUrl)).status, 200);
    const replacement = await write('POST', replaceUrl + '&caption=New', small);
    assert.equal(replacement.version, original.version + 1);
    assert.notEqual(replacement.photoId, original.photoId);
    assert.equal((await fetch(originalUrl)).status, 404);
    await write('POST', replaceUrl, small, 409, 'ERR_LIST_STALE');
    const gallery = (await catalog()).entries.find((item) => item.id === first.id).photos;
    assert.equal(gallery.length, 1);
    assert.equal(gallery[0].caption, 'New');
    const replaced = await fetch(baseUrl + gallery[0].url);
    assert.equal((await sharp(Buffer.from(await replaced.arrayBuffer())).metadata()).width, 8);

    if (tempRoot) {
      const standalone = await write('POST', '/lists', { title: 'Отдельная подборка', published: true });
      const standaloneEntry = await write('POST', '/entries', { ...building, listId: standalone.id });
      const unranked = (await catalog()).entries.find((item) => item.id === standaloneEntry.id);
      assert.equal(unranked.rank, null);
      assert.equal(unranked.status, 'participant');
      const images = '/entries/' + standaloneEntry.id + '/photos?version=';
      for (let version = 1; version <= 12; version++) {
        await write('POST', images + version, small);
      }
      await write('POST', images + 13, small, 409, 'ERR_LIST_PHOTO_LIMIT');
      const full = (await catalog()).entries.find((item) => item.id === standaloneEntry.id).photos;
      assert.equal(full.length, 12);
      const swap = await write('POST', images + '13&replaceId=' + full[0].id, small);
      const afterSwap = (await catalog()).entries.find((item) => item.id === standaloneEntry.id).photos;
      assert.deepEqual(
        afterSwap.map((photo) => photo.id),
        [...full.slice(1).map((photo) => photo.id), swap.photoId]
      );
      await write('DELETE', deletePath(await currentList(standalone.id)));

      // Simulate a contour disappearing in a later OSM import. Preserve editorial content and avoid a phantom marker.
      const osm = new Database(path.join(tempRoot, 'osm.db'));
      try {
        osm.prepare("DELETE FROM building_contours WHERE osm_type = 'way' AND osm_id = ?").run(osmId);
      } finally {
        osm.close();
      }
      const orphan = (await catalog()).entries.find((item) => item.id === first.id);
      assert.equal(orphan.available, false);
      assert.equal(orphan.lat, null);
      assert.equal(orphan.lon, null);
      assert.equal(orphan.description, winner.description);
    }

    await write('PUT', draftPath, { published: false, version: published.version });
    await checkAvailability(hidden.lists.length > 0);
    const replacementUrl = '/photos/' + replacement.photoId;
    assert.equal((await fetch(baseUrl + catalogPath + replacementUrl)).status, 404);
    assert.equal((await callApi(adminPath + replacementUrl)).status, 200);
    await write('DELETE', secondPath + '?version=' + updated.version);
    await write('DELETE', deletePath(await currentList(draft.id)));
    assert.equal((await callApi(adminPath + replacementUrl)).status, 404);
    await write('DELETE', deletePath(await currentList(next.id)));
    await write('DELETE', categoryPath + '?version=1');
  } finally {
    // The PostgreSQL suite can reuse a database. Only remove records created by this invocation.
    if (!tempRoot) {
      const current = await catalog(true);
      for (const item of current.lists.filter((item) => item.categoryId === category.id)) {
        await write('DELETE', deletePath(item));
      }
      if (current.categories.some((item) => item.id === category.id))
        await write('DELETE', categoryPath + '?version=1');
    }
  }
}
